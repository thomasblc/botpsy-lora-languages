// How BotPsy's chat template (tokenizer.chat_template in the GGUF, copied to
// docs/chat_template.jinja) renders tools and tool calls, rebuilt as plain text.
//
// Why this exists: the SDK trainer (common_opt_sft_dataset_init in qvac-fabric)
// reads only `role` and `content` from each training message. A `tools` key on
// the row and `tool_calls` on a message are ignored. So a training row must carry
// the tool definitions and the tool calls as text, written exactly the way the
// template writes them at inference time. scripts/format-probe.mjs checks this
// text against the real prompt the SDK builds (same prompt token count, same
// greedy output) before any training.
import { readFileSync } from 'node:fs'

export const RECIPE_DIR = new URL('..', import.meta.url).pathname.replace(/\/$/, '')
export const TOOLS = JSON.parse(readFileSync(`${RECIPE_DIR}/tools.json`, 'utf8'))

const TOOLS_HEADER = '# Tools\n\nYou have access to the following functions:\n\n<tools>'
const TOOLS_FOOTER = '\n</tools>' +
  '\n\nIf you choose to call a function ONLY reply in the following format with NO suffix:\n\n' +
  '<tool_call>\n<function=example_function_name>\n<parameter=example_parameter_1>\nvalue_1\n</parameter>\n' +
  '<parameter=example_parameter_2>\nThis is the value for the second parameter\nthat can span\nmultiple lines\n</parameter>\n' +
  '</function>\n</tool_call>\n\n<IMPORTANT>\nReminder:\n' +
  '- Function calls MUST follow the specified format: an inner <function=...></function> block must be nested within <tool_call></tool_call> XML tags\n' +
  '- Required parameters MUST be specified\n' +
  '- You may provide optional reasoning for your function call in natural language BEFORE the function call, but NOT after\n' +
  '- If there is no function call available, answer the question like normal with your current knowledge and do not tell the user about function calls\n' +
  '</IMPORTANT>'

// JSON with Python json.dumps separators (", " and ": "), key order kept.
export function pyJson (v) {
  if (Array.isArray(v)) return '[' + v.map(pyJson).join(', ') + ']'
  if (v && typeof v === 'object') return '{' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + pyJson(x)).join(', ') + '}'
  return JSON.stringify(v)
}

// The SDK rewrites each property schema with its keys in this order (seen in the
// engine's debug log of the rendered prompt, scripts/prompt-dump.mjs).
const PROP_KEY_ORDER = ['type', 'description', 'enum']
function sdkParameters (p) {
  const properties = Object.fromEntries(Object.entries(p.properties || {}).map(([k, v]) => {
    const ordered = {}
    for (const key of PROP_KEY_ORDER) if (key in v) ordered[key] = v[key]
    for (const [key, val] of Object.entries(v)) if (!(key in ordered)) ordered[key] = val
    return [k, ordered]
  }))
  return { ...p, properties }
}

// The shapes a tool can take when the engine hands it to the template.
export const TOOL_SHAPES = {
  // OpenAI style, what llama.cpp's chat layer builds from a tool definition
  nested: (t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: sdkParameters(t.parameters) } }),
  // the definition as written in tools.json
  flat: (t) => ({ type: 'function', name: t.name, description: t.description, parameters: sdkParameters(t.parameters) })
}
export const JSON_STYLES = { py: pyJson, compact: (v) => JSON.stringify(v) }

// The final choice, set from the probe result (see DATA.md, "Format check").
export const CHOSEN = { shape: 'nested', json: 'py' }

// With tools and no system message, SDK 0.23 added this default system prompt; the
// template writes it after the tools block. eval.mjs passes it explicitly.
export const SYSTEM_PROMPT = 'You are a helpful assistant.'

// v2 context prompt (audit fix 3): the same for every language, used by the
// prompt-only control and by the adapter, which is trained with it.
export const CONTEXT_PROMPT = 'You are a helpful assistant in a phone app. Requests may be written in a ' +
  'language other than English: understand them in that language. The app resolves the user\'s ' +
  'location, contacts, dates and times on its own, so do not ask the user for optional details. ' +
  'Call the right tool with what the user said.'
// Night run (2026-12-09): compact prompt. With native tools the template writes every tool
// as nested JSON plus a fixed 900-character reminder, about 1,400 of the 1,536 tokens of a
// row, and the trainer pays for every 128-token chunk of the row. The compact prompt writes
// the tools as one line each in the system text instead: every tool name, every argument
// name with its type and required flag (*), one short description per tool, and the call
// format shown on one example (placeholders such as "TOOL" were copied literally by the base
// model on 3 of 10 dev cases, 2026-12-09). completion() then gets NO tools (the template writes no tools block), and the
// answer is parsed with the SDK's own qwen35 parser (lib/toolparse.mjs), the code the SDK
// runs when tools are passed natively. Generated from tools.json, so it cannot drift.
export const COMPACT_DESC = {
  set_alarm: 'set an alarm',
  get_weather: 'weather forecast',
  create_event: 'add an event or reminder to the calendar',
  list_events: 'list calendar events',
  play_music: 'play music',
  play_radio: 'play a radio station',
  send_email: 'write an email to a person, relation or email address',
  read_email: 'read emails from a person or relation',
  get_time: 'current time in a place or time zone',
  get_route: 'directions or traffic to a place; mode is the means of transport',
  get_news: 'latest news on a topic',
  web_search: 'search the web for a fact; query is the whole question',
  find_recipe: 'recipe or cooking advice for a food'
}
export function compactToolLine (t) {
  const req = new Set(t.parameters.required || [])
  const args = Object.entries(t.parameters.properties || {}).map(([k, v]) => `${k}${req.has(k) ? '*' : ''}: ${v.type}`)
  if (!COMPACT_DESC[t.name]) throw new Error(`no compact description for tool ${t.name}`)
  return `${t.name}(${args.join(', ')}): ${COMPACT_DESC[t.name]}`
}
export const COMPACT_PROMPT = 'You are a helpful assistant in a phone app. Requests may be written in a ' +
  'language other than English: understand them in that language. The app resolves the user\'s ' +
  'location, contacts, dates and times on its own, so do not ask for optional details. Call the ' +
  'right tool with what the user said: copy argument values word for word from the request, and ' +
  'leave out optional arguments the user did not give. If no tool fits, answer briefly.\n\n' +
  'Tools (* marks a required argument):\n' + TOOLS.map(compactToolLine).join('\n') + '\n\n' +
  'To call a tool, reply only with the call. Example for "weather in Paris":\n<tool_call>\n' +
  '<function=get_weather>\n<parameter=place>\nParis\n</parameter>\n</function>\n</tool_call>'

export const SYSTEM_PROMPTS = { default: SYSTEM_PROMPT, context: CONTEXT_PROMPT, compact: COMPACT_PROMPT }
export function systemPrompt (name = 'default') {
  if (!(name in SYSTEM_PROMPTS)) throw new Error(`unknown prompt "${name}" (${Object.keys(SYSTEM_PROMPTS).join(', ')})`)
  return SYSTEM_PROMPTS[name]
}
// Prompts that carry the tools in their own text: no native tools at inference, no tools
// block in the training row.
export const TEXT_TOOL_PROMPTS = new Set(['compact'])
export const toolsInText = (name) => TEXT_TOOL_PROMPTS.has(name)

export function toolsBlock (tools = TOOLS, { shape = CHOSEN.shape, json = CHOSEN.json } = {}) {
  const ser = JSON_STYLES[json]
  const toShape = TOOL_SHAPES[shape]
  return TOOLS_HEADER + tools.map((t) => '\n' + ser(toShape(t))).join('') + TOOLS_FOOTER
}

// The system message content of a training row: what the template writes inside
// the system turn when tools and the system prompt are passed natively.
// opts.prompt: 'default', 'context' or 'compact' (tools already in the prompt text).
export const systemText = (opts = {}) => toolsInText(opts.prompt) ? systemPrompt(opts.prompt) : toolsBlock(TOOLS, opts) + '\n\n' + systemPrompt(opts.prompt)

// One or more tool calls as the template writes an assistant turn whose content
// is empty: calls joined by a newline, parameters in the order given.
export function toolCallText (calls) {
  return calls.map((c) => {
    const params = Object.entries(c.arguments).map(([k, v]) => {
      const val = (v && typeof v === 'object') ? JSON.stringify(v) : String(v)
      return `<parameter=${k}>\n${val}\n</parameter>\n`
    }).join('')
    return `<tool_call>\n<function=${c.name}>\n${params}</function>\n</tool_call>`
  }).join('\n')
}

// A training row: the tools block as the system message, the user request, the
// assistant answer (tool call text, or plain text for the no-tool cases).
export function trainingRow (c, opts) {
  const answer = c.calls.length ? toolCallText(c.calls) : c.reply
  return {
    messages: [
      { role: 'system', content: systemText(opts) },
      { role: 'user', content: c.request },
      { role: 'assistant', content: answer }
    ]
  }
}

// The full text the template renders for a training row (no generation prompt).
// The last assistant turn after the user query gets an empty think block.
export function renderTrainingText (row) {
  const [sys, user, asst] = row.messages
  return `<|im_start|>system\n${sys.content.trim()}<|im_end|>\n` +
    `<|im_start|>user\n${user.content.trim()}<|im_end|>\n` +
    `<|im_start|>assistant\n<think>\n\n</think>\n\n${asst.content.trim()}<|im_end|>`
}
