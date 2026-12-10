// Token count of the system prompt and of whole training rows, context prompt (tools passed
// natively, the template's tools block) vs compact prompt (tools written in the prompt text),
// measured with BotPsy's own tokenizer and chat template (promptTokens of a 1-token completion).
// Row counts include the generation prompt the template appends (about 10 tokens): an upper
// bound, the same for both prompts.
// Writes results/v2/night/prompt-tokens.json (Swahili, rows of data/sw-KE/train_fit.jsonl); with
// --locale am-ET, results/v2/night-am-ET/prompt-tokens.json from data/am-ET/train_fit.jsonl.
// Usage: node scripts/prompt-tokens.mjs [--locale sw-KE|am-ET] [--rows 20]
import { loadModel, completion, unloadModel } from '@qvac/sdk'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { RECIPE_DIR, TOOLS, systemText, systemPrompt } from '../lib/format.mjs'
import { MODEL_PATH, arg, log } from '../lib/sys.mjs'
import { median } from '../lib/score.mjs'
import { nightLocale } from '../lib/night.mjs'

const N = Number(arg('rows', '20'))
const NL = nightLocale()
const rows = readFileSync(`${RECIPE_DIR}/data/${NL.locale}/train_fit.jsonl`, 'utf8').trim().split('\n').slice(0, N).map((l) => JSON.parse(l))
let modelId
async function count (history, tools) {
  const run = completion({ modelId, history, stream: true, kvCache: false, ...(tools ? { tools, toolDialect: 'qwen35' } : {}), generationParams: { temperature: 0, predict: 1, reasoningBudget: 0 } })
  for await (const _ of run.events) { /* drain */ }
  return (await run.final).stats?.promptTokens
}
const out = { model: MODEL_PATH, rowsMeasured: rows.length }
try {
  modelId = await loadModel({ modelSrc: MODEL_PATH, modelType: 'llamacpp-completion', modelConfig: { ctxSize: 4096, tools: true, reasoningBudget: 0, device: 'gpu' } })
  const user = { role: 'user', content: 'x' }
  const userOnly = await count([user], null)
  // what eval.mjs sends: context = prompt + native tools; compact = prompt text only
  const ctxSys = await count([{ role: 'system', content: systemPrompt('context') }, user], TOOLS)
  const cmpSys = await count([{ role: 'system', content: systemPrompt('compact') }, user], null)
  out.systemTokens = { context: ctxSys - userOnly, compact: cmpSys - userOnly, note: 'prompt tokens with a 1-character user message, minus the same without a system message' }
  const ctxRows = []; const cmpRows = []
  for (const r of rows) {
    ctxRows.push(await count(r.messages, null))
    const m = [{ role: 'system', content: systemText({ prompt: 'compact' }) }, r.messages[1], r.messages[2]]
    cmpRows.push(await count(m, null))
  }
  out.rowTokens = {
    context: { median: median(ctxRows), max: Math.max(...ctxRows), min: Math.min(...ctxRows) },
    compact: { median: median(cmpRows), max: Math.max(...cmpRows), min: Math.min(...cmpRows) }
  }
  out.ratio = { system: Number((out.systemTokens.compact / out.systemTokens.context).toFixed(3)), rowMedian: Number((out.rowTokens.compact.median / out.rowTokens.context.median).toFixed(3)) }
  log(JSON.stringify(out))
} finally {
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  mkdirSync(NL.out, { recursive: true })
  writeFileSync(`${NL.out}/prompt-tokens.json`, JSON.stringify(out, null, 2))
}
process.exit(0)
