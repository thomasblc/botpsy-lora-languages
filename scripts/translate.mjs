// Translate-first pipeline, step 1: translates every request of the shared held-out set of one
// locale to English with a QVAC translation model, once, and caches the result.
//
//   node scripts/translate.mjs --locale sw-KE --translator afrislm-0.8b-q8 [--limit N]
//
// Translators (one model loaded at a time, greedy decoding):
//   afrislm-0.8b-q8   TranslatePsy-AfriSLM-0.8B Q8_0 (sw-KE, am-ET)
//   afrislm-2b-q8     TranslatePsy-AfriSLM-2B Q8_0 (sw-KE, am-ET)
//   bergamot          Bergamot es->en (Mozilla's engine, SDK registry BERGAMOT_ES_EN; es-ES)
// TranslatePsy runs through the SDK's translate(): it detects the family from the GGUF file name
// and applies the model card prompt and its own deterministic decoding (temp 0, top_k 1,
// repeat_penalty 1, reasoning budget 0). Bergamot runs with beamSize 1 (greedy).
//
// Output: data/translated/<locale>-<translator>.jsonl, one row per held-out id:
//   { id, massive_id, source, english, ms }
// and data/translated/<locale>-<translator>.meta.json (model, settings, load time, median and
// p90 latency, peak memory of the process tree, wall time). Rows already in the file are kept and
// not translated again, so the step runs once.
import { loadModel, translate, unloadModel, BERGAMOT_ES_EN } from '@qvac/sdk'
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { RECIPE_DIR } from '../lib/format.mjs'
import { arg, log, memorySampler } from '../lib/sys.mjs'
import { median, percentile } from '../lib/score.mjs'

const LOCALE = arg('locale', 'sw-KE')
const TRANSLATOR = arg('translator', 'afrislm-0.8b-q8')
const LIMIT = Number(arg('limit', '0'))
const M = `${homedir()}/.qvac/models`
const FROM = { 'sw-KE': 'sw', 'am-ET': 'am', 'es-ES': 'es' }[LOCALE]
if (!FROM) throw new Error('--locale must be sw-KE, am-ET or es-ES')

const TRANSLATORS = {
  'afrislm-0.8b-q8': { name: 'TranslatePsy-AfriSLM-0.8B Q8_0', src: process.env.TRANSLATEPSY_GGUF || `${M}/8571bdd28c51f74d_TranslatePsy-AfriSLM-0.8B-Q8_0-imat.gguf`, type: 'llamacpp-completion', locales: ['sw-KE', 'am-ET'] },
  'afrislm-2b-q8': { name: 'TranslatePsy-AfriSLM-2B Q8_0', src: process.env.TRANSLATEPSY_2B_GGUF || `${M}/c1749f6230cc8917_TranslatePsy-AfriSLM-2B-Q8_0-imat.gguf`, type: 'llamacpp-completion', locales: ['sw-KE', 'am-ET'] },
  bergamot: { name: 'Bergamot es-en (BERGAMOT_ES_EN, 2026-04-28)', src: BERGAMOT_ES_EN, type: 'nmtcpp-translation', locales: ['es-ES'] }
}
const T = TRANSLATORS[TRANSLATOR]
if (!T) throw new Error(`--translator must be one of ${Object.keys(TRANSLATORS).join(', ')}`)
if (!T.locales.includes(LOCALE)) throw new Error(`${TRANSLATOR} is not used for ${LOCALE}`)
if (typeof T.src === 'string' && !existsSync(T.src)) throw new Error(`model not found: ${T.src}`)

const LLM_CONFIG = { ctxSize: 2048, device: 'gpu', reasoningBudget: 0 }
const NMT_CONFIG = { engine: 'Bergamot', from: 'es', to: 'en', beamSize: 1 }

const cases = readFileSync(`${RECIPE_DIR}/data/heldout/${LOCALE}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const todo0 = LIMIT ? cases.slice(0, LIMIT) : cases
const DIR = `${RECIPE_DIR}/data/translated`
mkdirSync(DIR, { recursive: true })
const OUT = `${DIR}/${LOCALE}-${TRANSLATOR}.jsonl`
const done = new Map(existsSync(OUT) ? readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((r) => [r.id, r]) : [])
const todo = todo0.filter((c) => !done.has(c.id))
log(`${LOCALE} ${TRANSLATOR}: ${todo0.length} cases, ${done.size} already cached, ${todo.length} to translate`)
if (!todo.length) process.exit(0)

async function tr (modelId, text) {
  const t0 = performance.now()
  const r = translate(T.type === 'nmtcpp-translation'
    ? { modelId, text, modelType: T.type, stream: false }
    : { modelId, text, from: FROM, to: 'en', modelType: T.type, stream: false })
  const out = await r.text
  const stats = await r.stats.catch(() => undefined)
  return { english: String(out).trim(), ms: Math.round(performance.now() - t0), stats }
}

const mem = memorySampler()
const t0 = Date.now()
let modelId
const ms = []
let err = null
let loadMs = null
try {
  const tl = performance.now()
  modelId = await loadModel({
    modelSrc: T.src,
    modelType: T.type,
    modelConfig: T.type === 'nmtcpp-translation' ? NMT_CONFIG : LLM_CONFIG,
    onProgress: (p) => { if (p.percentage >= 100 || Math.round(p.percentage) % 25 === 0) log(`download ${p.percentage.toFixed(0)}% (${(p.downloaded / 1e6).toFixed(1)}/${(p.total / 1e6).toFixed(1)} MB)`) }
  })
  loadMs = Math.round(performance.now() - tl)
  log(`${T.name} loaded in ${loadMs} ms`)
  await tr(modelId, todo[0].request) // warm-up, not recorded
  for (const c of todo) {
    const r = await tr(modelId, c.request)
    ms.push(r.ms)
    const row = { id: c.id, massive_id: c.massive_id, locale: LOCALE, translator: TRANSLATOR, source: c.request, english: r.english, ms: r.ms, tokens: r.stats?.totalTokens ?? null }
    appendFileSync(OUT, JSON.stringify(row) + '\n')
    log(`${c.id} ${r.ms} ms  ${c.request}  ->  ${r.english}`)
  }
} catch (e) {
  err = String(e?.stack || e)
  log('ERROR', err)
} finally {
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  const m = mem.stop()
  const all = existsSync(OUT) ? readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
  const lat = all.map((r) => r.ms)
  const meta = {
    locale: LOCALE, translator: TRANSLATOR, model: T.name, modelSrc: typeof T.src === 'string' ? T.src : T.src?.name || 'BERGAMOT_ES_EN',
    sdk: '@qvac/sdk 0.26.0', api: 'translate()', from: FROM, to: 'en',
    settings: T.type === 'nmtcpp-translation' ? NMT_CONFIG : { load: LLM_CONFIG, generation: 'TranslatePsy family params applied by translate(): temp 0, top_k 1, top_p 1, repeat_penalty 1, predict 256, seed 0, reasoning budget 0; model card prompt' },
    rows: all.length, heldoutCases: cases.length, complete: all.length === cases.length,
    loadMs, medianMs: median(lat), p90Ms: percentile(lat, 90), meanMs: lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null,
    peakRssGB: Number(m.peakRssGB.toFixed(2)), peakSwapAddedGB: Number(m.peakSwapAddedGB.toFixed(2)),
    wallS: Math.round((Date.now() - t0) / 1000), finishedAt: new Date().toISOString(), error: err
  }
  // the peak of the first full run is kept when a later call only fills gaps
  const metaFile = `${DIR}/${LOCALE}-${TRANSLATOR}.meta.json`
  const prev = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : null
  if (prev && ms.length < prev.rows) { meta.peakRssGB = Math.max(meta.peakRssGB, prev.peakRssGB); meta.wallS += prev.wallS }
  writeFileSync(metaFile, JSON.stringify(meta, null, 2))
  log(`${LOCALE} ${TRANSLATOR}: ${all.length}/${cases.length} rows, median ${meta.medianMs} ms, p90 ${meta.p90Ms} ms, peak ${meta.peakRssGB} GB, wall ${meta.wallS} s`)
  process.exit(err ? 1 : 0)
}
