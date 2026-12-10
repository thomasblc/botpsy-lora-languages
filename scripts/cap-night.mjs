// Night run: measures every training and validation row of data/night/ with BotPsy's own
// tokenizer and chat template, and drops the few rows longer than --max-tokens (default 480).
// Why: the trainer pads or cuts every row to one contextLength, and train.mjs sets it to the
// longest row plus 32, rounded up to 128. With the compact prompt the median row is about 417
// tokens, but a handful of long requests reach 524, which would move every row from 4 steps of
// 128 tokens (contextLength 512) to 5 (640): 25% more training time for 9 rows of 4,275.
// Counts are promptTokens of a 1-token completion on the row (they include the generation prompt
// the template appends, about 10 tokens: an upper bound, the measure train.mjs uses).
// Rewrites data/night/train_fit.jsonl, val.jsonl and train.jsonl without the dropped rows, writes
// data/night/row-tokens.json and adds a "lengthCap" entry to results/v2/night/build-stats.json.
// Run after scripts/build-night.mjs (run-night.sh does).
// Locales (lib/night.mjs): sw-KE (default) works on data/night/ and results/v2/night/; am-ET on
// data/night-am-ET/ and results/v2/night-am-ET/. Amharic is written in Ge'ez script, which BotPsy's
// tokenizer splits into many more tokens than Swahili, so for a locale other than sw-KE the script
// also records the length distribution by source and how many rows each contextLength would keep
// (row-tokens.json "fits"), and REFUSES to drop more than --max-drop-pct percent of the rows
// (default 5): it then writes row-tokens.json, leaves the data files as they are and exits 2, so a
// run never trains on a silently thinned mix; choose a larger --max-tokens (contextLength 640,
// 768 or 1024) or accept the drop with --max-drop-pct.
// Usage: node scripts/cap-night.mjs [--locale sw-KE|am-ET] [--max-tokens 480] [--max-drop-pct 5]
import { loadModel, completion, unloadModel } from '@qvac/sdk'
import { readFileSync, writeFileSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { MODEL_PATH, arg, log } from '../lib/sys.mjs'
import { median, percentile } from '../lib/score.mjs'
import { nightLocale } from '../lib/night.mjs'

const NL = nightLocale()
const SW = NL.lang === 'sw'
const MAX = Number(arg('max-tokens', '480'))
const MAX_DROP_PCT = Number(arg('max-drop-pct', '5'))
const D = NL.data
const read = (f) => readFileSync(`${D}/${f}`, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
const writeJsonl = (f, rows) => writeFileSync(`${D}/${f}`, rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
const fit = read('train_fit.jsonl'); const val = read('val.jsonl')
let modelId
const tokens = {}
try {
  modelId = await loadModel({ modelSrc: MODEL_PATH, modelType: 'llamacpp-completion', modelConfig: { ctxSize: 4096, reasoningBudget: 0, device: 'gpu' } })
  const t0 = Date.now()
  for (const r of [...fit, ...val]) {
    const run = completion({ modelId, history: r.messages, stream: true, kvCache: false, generationParams: { temperature: 0, predict: 1, reasoningBudget: 0 } })
    for await (const _ of run.events) { /* drain */ }
    tokens[r.id] = (await run.final).stats?.promptTokens
    if (!Number.isFinite(tokens[r.id])) throw new Error(`no token count for ${r.id}`)
  }
  log(`measured ${Object.keys(tokens).length} rows in ${Math.round((Date.now() - t0) / 1000)} s`)
} finally {
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
}
const keep = (r) => tokens[r.id] <= MAX
const dropped = [...fit, ...val].filter((r) => !keep(r)).map((r) => ({ id: r.id, source: r.source, tokens: tokens[r.id] }))
const all = Object.values(tokens)
// length distribution by source and rows kept per contextLength (longest row + 32, rounded up to
// 128, as train.mjs sets it): not written for Swahili, whose files stay as in the first night run
let extra = {}
if (!SW) {
  const bySrc = {}
  for (const r of [...fit, ...val]) (bySrc[r.source] ||= []).push(tokens[r.id])
  const dist = (xs) => ({ rows: xs.length, median: median(xs), p90: percentile(xs, 90), p95: percentile(xs, 95), max: Math.max(...xs) })
  const fits = [512, 640, 768, 1024].map((ctx) => {
    const cap = ctx - 32; const over = [...fit, ...val].filter((r) => tokens[r.id] > cap)
    const bySource = over.reduce((m, r) => { m[r.source] = (m[r.source] || 0) + 1; return m }, {})
    return { contextLength: ctx, maxTokens: cap, stepsPerRow: ctx / 128, fitPct: Math.round(1000 * (all.length - over.length) / all.length) / 10, dropped: over.length, droppedBySource: bySource }
  })
  extra = { distribution: { all: dist(all), bySource: Object.fromEntries(Object.entries(bySrc).map(([k, v]) => [k, dist(v)])) }, fits }
  const pct = 100 * dropped.length / all.length
  if (pct > MAX_DROP_PCT) {
    writeFileSync(`${D}/row-tokens.json`, JSON.stringify({ maxTokens: MAX, measuredWith: 'promptTokens of a 1-token completion (upper bound)', median: median(all), max: Math.max(...all), ...extra, refused: `would drop ${dropped.length} of ${all.length} rows (${pct.toFixed(1)}%), more than --max-drop-pct ${MAX_DROP_PCT}: data files left unchanged`, dropped, tokens }, null, 2))
    console.log(`row tokens: median ${median(all)}, max ${Math.max(...all)}; cap ${MAX} would drop ${dropped.length} of ${all.length} rows (${pct.toFixed(1)}%), over the ${MAX_DROP_PCT}% limit; data files left unchanged. Rows kept per contextLength: ${extra.fits.map((f) => `${f.contextLength}: ${f.fitPct}%`).join(', ')}. Choose --max-tokens (608 for 640, 736 for 768, 992 for 1024) or raise --max-drop-pct.`)
    process.exit(2)
  }
}
writeJsonl('train_fit.jsonl', fit.filter(keep))
writeJsonl('val.jsonl', val.filter(keep))
writeJsonl('train.jsonl', read('train.jsonl').filter((r) => tokens[r.id] === undefined || tokens[r.id] <= MAX))
writeFileSync(`${D}/row-tokens.json`, JSON.stringify({ maxTokens: MAX, measuredWith: 'promptTokens of a 1-token completion (upper bound)', median: median(all), max: Math.max(...all), ...extra, dropped, tokens }, null, 2))
const statsFile = `${NL.out}/build-stats.json`
const stats = JSON.parse(readFileSync(statsFile, 'utf8'))
const kept = fit.filter(keep)
const count = (xs) => xs.reduce((m, x) => { m[x.source] = (m[x.source] || 0) + 1; return m }, {})
stats.lengthCap = { maxTokens: MAX, medianTokens: median(all), maxTokensBefore: Math.max(...all), maxTokensAfter: Math.max(...[...kept, ...val.filter(keep)].map((r) => tokens[r.id])), ...(SW ? {} : { fits: extra.fits, distribution: extra.distribution }), dropped }
const meta = read('train.jsonl').filter((r) => r.split === 'fit')
const by = (xs, f) => xs.reduce((m, x) => { m[f(x)] = (m[f(x)] || 0) + 1; return m }, {})
stats.fit = { ...stats.fit, rows: kept.length, bySource: count(kept), byTool: by(meta, (x) => x.tool), [`${NL.lang}ByTool`]: by(meta.filter((x) => x.lang === NL.lang), (x) => x.tool), enSharePct: Math.round(1000 * (count(kept)[NL.src.en] || 0) / kept.length) / 10, syntheticSharePct: Math.round(1000 * (count(kept)[NL.src.synthetic] || 0) / kept.length) / 10 }
stats.val = { rows: val.filter(keep).length, bySource: count(val.filter(keep)) }
writeFileSync(statsFile, JSON.stringify(stats, null, 2))
console.log(`row tokens: median ${median(all)}, max ${Math.max(...all)}; cap ${MAX}: dropped ${dropped.length} (${dropped.map((d) => `${d.id} ${d.tokens}`).join(', ') || 'none'}); fit ${kept.length} ${JSON.stringify(count(kept))}, val ${val.filter(keep).length}; max after cap ${stats.lengthCap.maxTokensAfter}`)
process.exit(0)
