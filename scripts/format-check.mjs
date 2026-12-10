// Format check: run once before training (run-all.sh runs it first).
//
// The SDK trainer reads only `role` and `content` from each training message, so
// lib/format.mjs writes the tools block and the tool calls as text. This script
// asks the engine to render prompts (debug log "formatted prompt: ...") and
// checks, character for character:
//   A. tools passed natively  ==  the same tools written as system text
//   B. a past tool call passed natively (toolCalls on the assistant turn) starts
//      with exactly the text of our training row (one call, two calls, no call)
// Exit code 0 only if every check passes. Result in results/format-check.json.
//
//   C. the prompt the engine renders at inference (system + user, generation prompt) is a
//      prefix of the training text: the model sees exactly that prefix at inference
// Prompts that carry the tools in their own text (compact, night run): no native tools at
// inference, so A checks that the rendered prompt has no tools block and holds the prompt text,
// and B renders the past tool call without native tools.
// Usage: node scripts/format-check.mjs [--prompt context|default|compact]
//   (v2 trains and evaluates the adapter with the context prompt: run with --prompt context;
//    the night run uses --prompt compact)
import { writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'

// The engine prints rendered prompts at debug level only: SDK logger at debug
// (config file below) and engine verbosity 3 (modelConfig).
const cfg = `${tmpdir()}/botpsy-sw-lora-debug.config.json`
writeFileSync(cfg, JSON.stringify({ loggerLevel: 'debug', loggerConsoleOutput: false }))
process.env.QVAC_CONFIG_PATH = cfg
const { loadModel, completion, unloadModel, subscribeServerLogs } = await import('@qvac/sdk')
const { TOOLS, systemPrompt, systemText, trainingRow, renderTrainingText, RECIPE_DIR, toolsInText } = await import('../lib/format.mjs')
const { MODEL_PATH, log, arg } = await import('../lib/sys.mjs')
const PROMPT = arg('prompt', 'context')
const SYSTEM_PROMPT = systemPrompt(PROMPT)
const OPTS = { prompt: PROMPT }
const TEXT_TOOLS = toolsInText(PROMPT)
const NATIVE = TEXT_TOOLS ? null : TOOLS

const prompts = []
const stop = subscribeServerLogs((l) => {
  const m = String(l.message)
  const i = m.indexOf('formatted prompt: ')
  if (i >= 0) prompts.push(m.slice(i + 'formatted prompt: '.length))
})

async function render (modelId, history, tools) {
  prompts.length = 0
  const r = completion({ modelId, history, stream: true, kvCache: false, generationParams: { temperature: 0, seed: 7, predict: 1, reasoningBudget: 0, parallelToolCalls: true }, ...(tools ? { tools, toolDialect: 'qwen35' } : {}) })
  for await (const _ of r.events) { /* drain */ }
  await r.final
  await new Promise((resolve) => setTimeout(resolve, 300))
  return prompts.at(-1) ?? ''
}

const SAMPLES = [
  { request: 'weka kengele saa tatu kamili asubuhi', calls: [{ name: 'set_alarm', arguments: { time: 'saa tatu kamili asubuhi' } }] },
  { request: 'ongeza mkutano wa bodi kesho saa nne asubuhi', calls: [{ name: 'create_event', arguments: { title: 'mkutano wa bodi', date: 'kesho', time: 'saa nne asubuhi' } }] },
  { request: 'cheza muziki wa sauti sol na uniambie hali ya hewa ya nairobi', calls: [{ name: 'play_music', arguments: { artist: 'sauti sol' } }, { name: 'get_weather', arguments: { place: 'nairobi' } }] },
  { request: 'niambie utani', calls: [], reply: 'Sawa!' }
]

// Where two strings first differ, with some context, for the report.
function firstDiff (a, b) {
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (i === a.length && i === b.length) return null
  return { at: i, a: a.slice(Math.max(0, i - 120), i + 120), b: b.slice(Math.max(0, i - 120), i + 120) }
}

const out = { model: MODEL_PATH, prompt: PROMPT, systemPrompt: SYSTEM_PROMPT, checks: [] }
let modelId
try {
  modelId = await loadModel({ modelSrc: MODEL_PATH, modelType: 'llamacpp-completion', modelConfig: { ctxSize: 4096, tools: true, reasoningBudget: 0, verbosity: 3 } })
  log('model loaded')

  // A. tools block
  const user = { role: 'user', content: 'hali ya hewa iko aje arusha leo' }
  const native = await render(modelId, [{ role: 'system', content: SYSTEM_PROMPT }, user], NATIVE)
  const asText = await render(modelId, [{ role: 'system', content: systemText(OPTS) }, user], null)
  const nativeDefault = await render(modelId, [user], TOOLS)
  if (TEXT_TOOLS) out.checks.push({ name: 'A tools in the prompt text: no tools block rendered, prompt text present', pass: native.length > 0 && native === asText && !native.includes('<tools>') && native.includes(SYSTEM_PROMPT.trim()), diff: firstDiff(native, asText), nativeHead: native.slice(0, 300) })
  else out.checks.push({ name: 'A tools block as text == native tools', pass: native.length > 0 && native === asText, diff: firstDiff(native, asText) })
  // Informational only: SDK 0.23 added "You are a helpful assistant." when tools came
  // without a system message; 0.26 does not. eval.mjs always sends SYSTEM_PROMPT itself.
  out.info = { sdkAddsDefaultSystemPrompt: nativeDefault === native, nativeWithoutSystemHead: nativeDefault.slice(-200) }

  // B. training rows
  for (const c of SAMPLES) {
    const row = trainingRow(c, OPTS)
    const expected = renderTrainingText(row)
    const assistant = c.calls.length
      ? { role: 'assistant', content: '', toolCalls: c.calls.map((x, i) => ({ id: `call_${i}`, ...x })) }
      : { role: 'assistant', content: c.reply }
    const nativeRow = await render(modelId, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: c.request }, assistant], NATIVE)
    const textRow = await render(modelId, row.messages, null)
    // the engine's debug line adds one newline after the prompt (B renders end "<|im_end|>\n\n"
    // where the template writes one): drop it before the prefix test
    const genPrompt = (await render(modelId, [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: c.request }], NATIVE)).replace(/\n$/, '')
    out.checks.push({ name: `C inference prompt is a prefix of the training text (${c.calls.length} call)`, pass: genPrompt.length > 0 && expected.startsWith(genPrompt), diff: firstDiff(expected.slice(0, genPrompt.length), genPrompt), generationPromptTail: genPrompt.slice(-120) })
    out.checks.push({ name: `B native render starts with training text (${c.calls.length} call)`, pass: nativeRow.startsWith(expected), diff: firstDiff(nativeRow.slice(0, expected.length), expected), expectedTail: expected.slice(-260), nativeAround: nativeRow.slice(expected.length - 260, expected.length + 40) })
    out.checks.push({ name: `B training row rendered by the template == training text (${c.calls.length} call)`, pass: textRow.startsWith(expected), diff: firstDiff(textRow.slice(0, expected.length), expected) })
  }
  out.example = { trainingRow: trainingRow(SAMPLES[0], OPTS), renderedTail: renderTrainingText(trainingRow(SAMPLES[0], OPTS)).slice(-400) }
} catch (e) {
  out.error = String(e?.stack || e)
} finally {
  stop()
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  out.pass = !out.error && out.checks.length > 0 && out.checks.every((c) => c.pass)
  mkdirSync(`${RECIPE_DIR}/results/v2`, { recursive: true })
  writeFileSync(`${RECIPE_DIR}/results/v2/format-check-${PROMPT}.json`, JSON.stringify(out, null, 2))
  for (const c of out.checks) log(c.pass ? 'PASS' : 'FAIL', c.name)
  if (out.error) log('ERROR', out.error)
  log(out.pass ? 'format check passed' : 'format check FAILED', `-> results/v2/format-check-${PROMPT}.json`)
  process.exit(out.pass ? 0 : 1)
}
