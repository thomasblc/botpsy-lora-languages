// Shows which part of a training row carries the loss with assistantLossOnly: true.
// Re-implements the span search of the SDK trainer (common_opt_sft_dataset_init in
// qvac-fabric, common/finetune.cpp): after rendering the chat template, every span
// from "<|im_start|>assistant\n" (excluded) up to and including the next
// "<|im_end|>" is supervised; everything else (system prompt, tools, user request,
// role headers, padding) is masked. No model needed.
// Usage: node scripts/mask-check.mjs [--locale sw-KE] [--row 0] [--file data/night/train_fit.jsonl]
import { readFileSync } from 'node:fs'
import { RECIPE_DIR, renderTrainingText } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'

const i = Number(arg('row', '0'))
const file = arg('file', '') || `${RECIPE_DIR}/data/${arg('locale', 'sw-KE')}/train_fit.jsonl`
const row = JSON.parse(readFileSync(file, 'utf8').trim().split('\n')[i])
const text = renderTrainingText(row)
const START = '<|im_start|>assistant\n'; const END = '<|im_end|>'
const spans = []
let from = 0
for (;;) {
  const open = text.indexOf(START, from); if (open < 0) break
  const lo = open + START.length; const close = text.indexOf(END, lo)
  const hi = close < 0 ? text.length : close + END.length
  spans.push(text.slice(lo, hi)); from = hi
}
console.log(`row ${row.id}: ${text.length} characters rendered, ${spans.length} supervised span(s)`)
console.log(`masked prefix ends with: ${JSON.stringify(text.slice(text.indexOf(START) - 80, text.indexOf(START) + START.length))}`)
spans.forEach((s, k) => console.log(`supervised span ${k + 1} (${s.length} characters):\n${JSON.stringify(s)}`))
console.log(`share of rendered characters supervised: ${(100 * spans.join('').length / text.length).toFixed(1)}%`)
