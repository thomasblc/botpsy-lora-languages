// Night run, synthetic training rows, step 1: translates en-US MASSIVE TRAIN rows into the night
// locale's language (Swahili by default, Amharic with --locale am-ET or LOCALE=am-ET), offline,
// with TranslatePsy-AfriSLM-0.8B Q8_0 through the SDK's translate() (model card prompt,
// deterministic decoding, the same model and settings as scripts/translate.mjs, direction
// en -> sw or en -> am; the SDK maps "sw" to swh_Latn and "am" to amh_Ethi, "Amharic" in the model
// card prompt). Only the train split is read: no dev or test row is ever translated.
//
// What is translated:
//   - the plain utterance of every en-US train row whose intent maps to one of our tools
//     (lib/massive.mjs toCall), except rows whose text equals an English held-out request
//   - separately, every distinct slot value that becomes a tool argument in those rows
//     ("nine am", "friday", "john"), so scripts/build-night.mjs can keep a row only when the
//     translated value appears in the translated sentence
//   - Amharic only: the four English no-tool replies of lib/night.mjs (AM_REPLIES_EN)
// Output (cached, a row already translated is never translated again; <lang> = sw or am,
// <dir> = night for sw-KE, night-am-ET for am-ET):
//   data/<dir>/translated/en-<lang>-afrislm-0.8b-q8.jsonl          { massive_id, en, <lang>, ms }
//   data/<dir>/translated/en-<lang>-afrislm-0.8b-q8-slots.jsonl    { en, <lang>, ms }
//   data/<dir>/translated/en-<lang>-afrislm-0.8b-q8-replies.jsonl  { en, <lang>, ms } (Amharic only)
//   data/<dir>/translated/en-<lang>-afrislm-0.8b-q8.meta.json
//
// Usage: node scripts/translate-train.mjs [--locale sw-KE|am-ET] [--limit N]
import { loadModel, translate, unloadModel } from '@qvac/sdk'
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { RECIPE_DIR } from '../lib/format.mjs'
import { arg, log, memorySampler } from '../lib/sys.mjs'
import { median, percentile } from '../lib/score.mjs'
import { readLocale, toCall, normUtt, slotsOf, MAPPING } from '../lib/massive.mjs'
import { nightLocale } from '../lib/night.mjs'

const LIMIT = Number(arg('limit', '0'))
const MODEL = { name: 'TranslatePsy-AfriSLM-0.8B Q8_0', src: process.env.TRANSLATEPSY_GGUF || `${homedir()}/.qvac/models/8571bdd28c51f74d_TranslatePsy-AfriSLM-0.8B-Q8_0-imat.gguf` }
if (!existsSync(MODEL.src)) throw new Error(`model not found: ${MODEL.src}`)
const LLM_CONFIG = { ctxSize: 2048, device: 'gpu', reasoningBudget: 0 }
const NL = nightLocale()
const TO = NL.lang
const DIR = NL.translated
mkdirSync(DIR, { recursive: true })
const OUT = `${NL.cache}.jsonl`
const SLOTS = `${NL.cache}-slots.jsonl`
const REPLIES = `${NL.cache}-replies.jsonl`
const META = `${NL.cache}.meta.json`
const readJsonl = (p) => (existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

const heldEn = new Set(readJsonl(`${RECIPE_DIR}/data/heldout/en-US.jsonl`).map((r) => normUtt(r.request)))
// slot types that become arguments, per intent
const argSlotTypes = (intent) => new Set(Object.values(MAPPING[intent]?.args || {}).flat())
const rows = []
for (const r of readLocale('en-US')) {
  if (r.partition !== 'train') continue
  const c = toCall(r)
  if (!c || c.tool === 'no_tool') continue
  if (heldEn.has(normUtt(r.utt))) continue
  const types = argSlotTypes(r.intent)
  rows.push({ id: r.id, utt: r.utt, values: slotsOf(r.annot_utt).filter((s) => types.has(s.type)).map((s) => s.value) })
}
const todoRows0 = LIMIT ? rows.slice(0, LIMIT) : rows
const done = new Map(readJsonl(OUT).map((x) => [x.massive_id, x]))
const doneSlots = new Map(readJsonl(SLOTS).map((x) => [x.en, x]))
const todoRows = todoRows0.filter((r) => !done.has(r.id))
const todoValues = [...new Set(todoRows0.flatMap((r) => r.values))].filter((v) => !doneSlots.has(v))
const doneReplies = new Set(readJsonl(REPLIES).map((x) => x.en))
const todoReplies = (NL.repliesEn || []).filter((v) => !doneReplies.has(v))
log(`en-US train rows mapped to a tool: ${rows.length}; to translate now: ${todoRows.length} sentences (${done.size} cached), ${todoValues.length} slot values (${doneSlots.size} cached)${NL.repliesEn ? `, ${todoReplies.length} no-tool replies (${doneReplies.size} cached)` : ''}`)
if (!todoRows.length && !todoValues.length && !todoReplies.length) process.exit(0)

async function tr (modelId, text) {
  const t0 = performance.now()
  const r = translate({ modelId, text, from: 'en', to: TO, modelType: 'llamacpp-completion', stream: false })
  const out = await r.text
  return { text: String(out).trim(), ms: Math.round(performance.now() - t0) }
}

const mem = memorySampler()
const t0 = Date.now()
let modelId; let err = null; let loadMs = null
const ms = []
try {
  const tl = performance.now()
  modelId = await loadModel({ modelSrc: MODEL.src, modelType: 'llamacpp-completion', modelConfig: LLM_CONFIG })
  loadMs = Math.round(performance.now() - tl)
  log(`${MODEL.name} loaded in ${loadMs} ms`)
  await tr(modelId, 'wake me up at seven am') // warm-up, not recorded
  let n = 0
  for (const r of todoRows) {
    const x = await tr(modelId, r.utt)
    ms.push(x.ms)
    appendFileSync(OUT, JSON.stringify({ massive_id: r.id, en: r.utt, [TO]: x.text, ms: x.ms }) + '\n')
    if (++n % 100 === 0 || n === todoRows.length) log(`sentences ${n}/${todoRows.length}  ${r.utt}  ->  ${x.text}`)
  }
  n = 0
  for (const v of todoValues) {
    const x = await tr(modelId, v)
    appendFileSync(SLOTS, JSON.stringify({ en: v, [TO]: x.text, ms: x.ms }) + '\n')
    if (++n % 200 === 0 || n === todoValues.length) log(`slot values ${n}/${todoValues.length}  ${v}  ->  ${x.text}`)
  }
  for (const v of todoReplies) {
    const x = await tr(modelId, v)
    appendFileSync(REPLIES, JSON.stringify({ en: v, [TO]: x.text, ms: x.ms }) + '\n')
    log(`reply  ${v}  ->  ${x.text}`)
  }
} catch (e) {
  err = String(e?.stack || e)
  log('ERROR', err)
} finally {
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  const m = mem.stop()
  const all = readJsonl(OUT)
  const prevMeta = existsSync(META) ? JSON.parse(readFileSync(META, 'utf8')) : null
  const meta = {
    translator: MODEL.name, modelSrc: MODEL.src, sdk: '@qvac/sdk 0.26.0', api: 'translate()', from: 'en', to: TO,
    settings: { load: LLM_CONFIG, generation: 'TranslatePsy family params applied by translate(): temp 0, top_k 1, top_p 1, repeat_penalty 1, predict 256, seed 0, reasoning budget 0; model card prompt' },
    source: 'Amazon MASSIVE 1.1 en-US, train split only, rows whose intent maps to one of the 13 tools; rows equal to an English held-out request skipped',
    candidateRows: rows.length, sentences: all.length, slotValues: readJsonl(SLOTS).length, ...(NL.repliesEn ? { noToolReplies: readJsonl(REPLIES).length } : {}),
    loadMs, medianSentenceMs: median(all.map((x) => x.ms)), p90SentenceMs: percentile(all.map((x) => x.ms), 90),
    peakRssGB: Math.max(Number(m.peakRssGB.toFixed(2)), prevMeta?.peakRssGB || 0), wallS: Math.round((Date.now() - t0) / 1000) + (prevMeta?.wallS || 0),
    finishedAt: new Date().toISOString(), error: err
  }
  writeFileSync(META, JSON.stringify(meta, null, 2))
  log(`done: ${meta.sentences}/${rows.length} sentences, ${meta.slotValues} slot values, median ${meta.medianSentenceMs} ms, peak ${meta.peakRssGB} GB, wall ${meta.wallS} s`)
  process.exit(err ? 1 : 0)
}
