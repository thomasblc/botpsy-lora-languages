// Builds the v2 tool-calling datasets from Amazon MASSIVE 1.1 (protocol: docs/DATA.md).
//
//   data/heldout/ids.json        the shared held-out: MASSIVE test ids that survive the
//                                filters in sw-KE, am-ET AND es-ES (and map to the same
//                                tool and argument names in en-US)
//   data/heldout/<locale>.jsonl  those ids in sw-KE, am-ET, es-ES and en-US, each scored
//                                against its own locale's MASSIVE slot values
//   data/<locale>/train.jsonl    rows from the locale's MASSIVE train split only (28 per tool)
//   data/<locale>/train_fit.jsonl  90% of train: what the LoRA trains on
//   data/<locale>/val.jsonl      the other 10%: validation loss only
//   data/<locale>/dev.jsonl      cases from the locale's MASSIVE dev split: epoch choice only
//
// Training rows carry the context system prompt (lib/format.mjs CONTEXT_PROMPT), the
// same prompt the adapter is evaluated with.
//
// --locale en-US builds the English control adapter's data the same way (en-US train split,
// 28 per tool, same 90/10 split, en-US dev for the epoch choice). en-US is MASSIVE's source text
// and has no judgments, so the judgment filter is skipped for it, and training rows whose
// utterance equals a held-out English utterance are dropped (the held-out filters only checked
// the target locales against their own train split). The shared held-out files are written only
// when missing, and the build stops if it would change them.
//
// Usage: node scripts/build-massive.mjs [--locale sw-KE|am-ET|es-ES|en-US] [--train-per-tool 28] [--dev-per-tool 8]
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { trainingRow, RECIPE_DIR } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'
import { readLocale, evalPool, judgedOk, toCall, normUtt, TARGET_LOCALES, LANG } from '../lib/massive.mjs'

const LOCALE = arg('locale', 'sw-KE')
const TRAIN_PER_TOOL = Number(arg('train-per-tool', '28'))
const DEV_PER_TOOL = Number(arg('dev-per-tool', '8'))
const PROMPT = 'context'
if (![...TARGET_LOCALES, 'en-US'].includes(LOCALE)) throw new Error(`--locale must be one of ${TARGET_LOCALES.join(', ')}, en-US`)

// seeded random, one stream per purpose so a change in one set never moves another
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
const shuffle = (a, rand) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] } return b }
const writeJsonl = (p, rows) => writeFileSync(p, rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
// the shared held-out is written once; a rebuild must reproduce it byte for byte
const writeOnce = (p, text) => {
  if (!existsSync(p)) return writeFileSync(p, text)
  if (readFileSync(p, 'utf8') !== text) throw new Error(`${p} would change: the shared held-out is fixed, stopping`)
}
const source = (loc) => `Amazon MASSIVE 1.1, ${loc}, CC BY 4.0`

const en = readLocale('en-US')
const enById = new Map(en.map((r) => [r.id, r]))
const rows = Object.fromEntries(TARGET_LOCALES.map((l) => [l, readLocale(l)]))
rows['en-US'] = en
const stats = { locale: LOCALE, pools: {}, sharedHeldout: null, train: null, dev: null }

// ---------- shared held-out ----------
const testPools = {}
for (const loc of TARGET_LOCALES) {
  const { pool, drops } = evalPool(loc, 'test', rows[loc], enById)
  testPools[loc] = pool
  stats.pools[`${loc} test`] = { surviving: pool.size, drops }
}
const sharedIds = [...testPools[TARGET_LOCALES[0]].keys()].filter((id) => TARGET_LOCALES.every((l) => testPools[l].has(id)))
  .sort((a, b) => Number(a) - Number(b))
const toolOf = (id) => testPools[TARGET_LOCALES[0]].get(id).c.tool
for (const id of sharedIds) if (!TARGET_LOCALES.every((l) => testPools[l].get(id).c.tool === toolOf(id))) throw new Error(`tool differs across locales for id ${id}`)
const byTool = {}
for (const id of sharedIds) byTool[toolOf(id)] = (byTool[toolOf(id)] || 0) + 1
stats.sharedHeldout = { ids: sharedIds.length, toolCases: sharedIds.filter((id) => toolOf(id) !== 'no_tool').length, noToolCases: byTool.no_tool || 0, byTool }

const HELD = `${RECIPE_DIR}/data/heldout`
mkdirSync(HELD, { recursive: true })
writeOnce(`${HELD}/ids.json`, JSON.stringify({ note: 'MASSIVE 1.1 test ids that survive the filters in sw-KE, am-ET and es-ES; scored in each locale and in en-US', ...stats.sharedHeldout, idList: sharedIds }, null, 2))
const heldCase = (loc, id, r, c) => ({ id: `massive-${id}`, massive_id: id, locale: loc, lang: LANG[loc], category: c.tool, intent: r.intent, annot_utt: r.annot_utt, source: source(loc), request: r.utt, expected_calls: c.calls })
const jsonl = (rows) => rows.map((x) => JSON.stringify(x)).join('\n') + '\n'
for (const loc of TARGET_LOCALES) writeOnce(`${HELD}/${loc}.jsonl`, jsonl(sharedIds.map((id) => { const x = testPools[loc].get(id); return heldCase(loc, id, x.r, x.c) })))
const heldEn = sharedIds.map((id) => { const x = testPools[TARGET_LOCALES[0]].get(id).en; return heldCase('en-US', id, x.r, x.c) })
writeOnce(`${HELD}/en-US.jsonl`, jsonl(heldEn))
// no training row may repeat a held-out request of the same language (no-op for the target
// locales, whose held-out requests are already absent from their train split)
const heldUtts = new Set((LOCALE === 'en-US' ? heldEn : sharedIds.map((id) => testPools[LOCALE].get(id).r)).map((x) => normUtt(x.request ?? x.utt)))

// ---------- training rows: the locale's own train split only ----------
const trainPools = {}
let droppedAsHeldout = 0
for (const r of rows[LOCALE]) {
  if (r.partition !== 'train' || !judgedOk(r, LOCALE)) continue
  if (heldUtts.has(normUtt(r.utt))) { droppedAsHeldout++; continue }
  const c = toCall(r)
  if (!c || c.tool === 'no_tool') continue // MASSIVE has no reference reply for no-tool requests
  ;(trainPools[c.tool] ||= []).push({ r, c })
}
const randTrain = rng(20261208)
const tools = Object.keys(trainPools).sort()
const train = []
stats.train = { availableAfterFilters: {}, perTool: TRAIN_PER_TOOL, droppedAsHeldoutUtterance: droppedAsHeldout }
for (const t of tools) {
  const seen = new Set()
  const pool = shuffle(trainPools[t], randTrain).filter(({ r }) => { const k = normUtt(r.utt); if (seen.has(k)) return false; seen.add(k); return true })
  stats.train.availableAfterFilters[t] = pool.length
  train.push(...pool.slice(0, TRAIN_PER_TOOL))
}
const trainCases = train.map(({ r, c }) => ({ id: `massive-${r.id}`, massive_id: r.id, intent: r.intent, tool: c.tool, annot_utt: r.annot_utt, request: r.utt, calls: c.calls }))
const byT = {}
for (const c of trainCases) (byT[c.tool] ||= []).push(c)
const fit = []; const val = []
for (const t of Object.keys(byT).sort()) {
  const s = shuffle(byT[t], randTrain); const nVal = Math.max(1, Math.round(s.length * 0.1))
  val.push(...s.slice(0, nVal)); fit.push(...s.slice(nVal))
}
const DIR = `${RECIPE_DIR}/data/${LOCALE}`
mkdirSync(DIR, { recursive: true })
const opts = { prompt: PROMPT }
writeJsonl(`${DIR}/train.jsonl`, trainCases.map((c) => ({ ...c, source: source(LOCALE), ...trainingRow(c, opts) })))
writeJsonl(`${DIR}/train_fit.jsonl`, shuffle(fit, randTrain).map((c) => ({ id: c.id, ...trainingRow(c, opts) })))
writeJsonl(`${DIR}/val.jsonl`, shuffle(val, randTrain).map((c) => ({ id: c.id, ...trainingRow(c, opts) })))
stats.train.rows = trainCases.length; stats.train.fit = fit.length; stats.train.val = val.length; stats.train.prompt = PROMPT

// ---------- dev cases: the locale's MASSIVE dev split, for epoch choice only ----------
const { pool: devPool, drops: devDrops } = evalPool(LOCALE, 'dev', rows[LOCALE], enById)
const randDev = rng(20261209)
const devByTool = {}
for (const x of devPool.values()) (devByTool[x.c.tool] ||= []).push(x)
const dev = []
for (const t of Object.keys(devByTool).sort()) dev.push(...shuffle(devByTool[t], randDev).slice(0, t === 'no_tool' ? 3 : DEV_PER_TOOL))
writeJsonl(`${DIR}/dev.jsonl`, dev.map((x) => heldCase(LOCALE, x.r.id, x.r, x.c)))
stats.dev = { surviving: devPool.size, drops: devDrops, selected: dev.length, toolCases: dev.filter((x) => x.c.tool !== 'no_tool').length }

mkdirSync(`${RECIPE_DIR}/results/v2`, { recursive: true })
writeFileSync(`${RECIPE_DIR}/results/v2/build-stats-${LOCALE}.json`, JSON.stringify(stats, null, 2))
console.log(JSON.stringify(stats, null, 2))
