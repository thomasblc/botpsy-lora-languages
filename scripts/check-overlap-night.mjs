// Night run: leakage and overlap checks of data/night/ (every source, synthetic rows included),
// no model needed. Fails (exit 1) when:
//   1. a training row (fit or val) does not come from MASSIVE's train split
//   2. a training row shares a MASSIVE id with the held-out set or a dev set (sw-KE, en-US)
//   3. a training request equals, after normalisation, a held-out request in Swahili or English
//      or a dev request: a translated en-US train row could collide with a held-out Swahili text
// Reported: near duplicates (token Jaccard >= 0.8 or character similarity >= 0.9) of the
// held-out requests among the training rows, by source; and the seen/unseen split of the
// held-out tool cases against train_fit (template seen: the slot-masked request is the template
// of a Swahili training row; values seen: every scored value appears in the Swahili training
// rows), used by scripts/compare-night.mjs.
// Writes results/v2/night/overlap-check.json and results/v2/night/seen-split.json.
// Locales (lib/night.mjs): sw-KE (default) checks data/night/ against data/heldout/sw-KE.jsonl and
// data/sw-KE/dev.jsonl; am-ET checks data/night-am-ET/ against data/heldout/am-ET.jsonl and
// data/am-ET/dev.jsonl and writes to results/v2/night-am-ET/ (en-US held-out and dev for both).
// Requests are compared after normalisation and the Ethiopic homophone fold (lib/canon.mjs), so
// ሐሙስ and ሀሙስ count as the same word (no effect on Latin text).
// Usage: node scripts/check-overlap-night.mjs [--locale sw-KE|am-ET] [--data-dir <dir>] [--out-dir <dir>]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { readLocale, readJsonl, normUtt, template } from '../lib/massive.mjs'
import { ethiopicFold } from '../lib/canon.mjs'
import { nightLocale } from '../lib/night.mjs'

const NL = nightLocale()
const LOC = NL.locale; const L = NL.lang; const NAME = NL.name
const key = (s) => ethiopicFold(normUtt(s))
const rows = readJsonl(`${NL.data}/train.jsonl`)
const fitIds = new Set(readJsonl(`${NL.data}/train_fit.jsonl`).map((r) => r.id))
const valIds = new Set(readJsonl(`${NL.data}/val.jsonl`).map((r) => r.id))
const held = { sw: readJsonl(`${RECIPE_DIR}/data/heldout/${LOC}.jsonl`), en: readJsonl(`${RECIPE_DIR}/data/heldout/en-US.jsonl`) }
const dev = { sw: readJsonl(`${RECIPE_DIR}/data/${LOC}/dev.jsonl`), en: readJsonl(`${RECIPE_DIR}/data/en-US/dev.jsonl`) }
const part = { [LOC]: new Map(readLocale(LOC).map((r) => [r.id, r.partition])), 'en-US': new Map(readLocale('en-US').map((r) => [r.id, r.partition])) }
const localeOf = (r) => (r.source === NL.src.real || r.source === NL.src.noTool ? LOC : 'en-US')

const filesMatch = rows.filter((r) => r.split === 'fit').every((r) => fitIds.has(r.id)) && rows.filter((r) => r.split === 'val').every((r) => valIds.has(r.id)) &&
  fitIds.size === rows.filter((r) => r.split === 'fit').length && valIds.size === rows.filter((r) => r.split === 'val').length
const wrongSplit = rows.filter((r) => part[localeOf(r)].get(r.massive_id) !== 'train').map((r) => r.id)
const banIds = new Map([...held.sw.map((r) => [r.massive_id, 'held-out']), ...dev.sw.map((r) => [r.massive_id, `${LOC} dev`]), ...dev.en.map((r) => [r.massive_id, 'en-US dev'])])
const idOverlap = rows.filter((r) => banIds.has(r.massive_id)).map((r) => `${r.id} (${banIds.get(r.massive_id)})`)
const trainText = new Map(rows.map((r) => [key(r.request), r]))
const textHits = (xs, what) => xs.filter((x) => trainText.has(key(x.request))).map((x) => `${what} ${x.id} = ${trainText.get(key(x.request)).id} (${trainText.get(key(x.request)).source})`)
const heldSwInTrain = textHits(held.sw, `held-out ${L}`)
const heldEnInTrain = textHits(held.en, 'held-out en')
const devInTrain = [...textHits(dev.sw, `dev ${L}`), ...textHits(dev.en, 'dev en')]

// near duplicates
const toks = (s) => new Set(key(s).split(' ').filter(Boolean))
const jaccard = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / Math.max(1, a.size + b.size - i) }
function lev (a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
const sim = (a, b) => 1 - lev(a, b) / Math.max(1, a.length, b.length)
const T = rows.map((r) => ({ id: r.id, source: r.source, lang: r.lang, t: toks(r.request), n: key(r.request) }))
function nearDups (cases, lang) {
  const out = []
  for (const h of cases) {
    const ht = toks(h.request); const hn = key(h.request)
    let best = null
    for (const t of T) {
      if (t.lang !== lang) continue
      const j = jaccard(ht, t.t)
      const s = Math.abs(hn.length - t.n.length) <= hn.length * 0.2 ? sim(hn, t.n) : 0
      if ((j >= 0.8 || s >= 0.9) && (!best || Math.max(j, s) > Math.max(best.jaccard, best.similarity))) best = { id: h.id, tool: h.category, request: h.request, closest: t.id, source: t.source, jaccard: Number(j.toFixed(2)), similarity: Number(s.toFixed(2)) }
    }
    if (best) out.push(best)
  }
  return out
}
const ndSw = nearDups(held.sw, L)
const ndEn = nearDups(held.en, 'en')
const bySource = (xs) => xs.reduce((m, x) => { m[x.source] = (m[x.source] || 0) + 1; return m }, {})

// seen vs unseen, against the rows of the language the adapter trains on (train_fit)
const vals = (calls) => calls.flatMap((c) => Object.entries(c.arguments).filter(([k]) => k !== 'query').map(([k, v]) => `${c.name}.${k}=${key(v)}`))
const tpl = (a) => ethiopicFold(template(a))
const fitSw = rows.filter((r) => r.split === 'fit' && r.lang === L)
const fitTemplates = new Set(fitSw.map((r) => tpl(r.annot_utt)))
const fitTemplatesReal = new Set(fitSw.filter((r) => r.source === NL.src.real).map((r) => tpl(r.annot_utt)))
const fitVals = new Set(fitSw.flatMap((r) => vals(r.calls)))
const nd = new Set(ndSw.map((d) => d.id))
const split = held.sw.map((h) => {
  const v = vals(h.expected_calls)
  return { id: h.id, tool: h.category, templateSeen: fitTemplates.has(tpl(h.annot_utt)), templateSeenInRealRows: fitTemplatesReal.has(tpl(h.annot_utt)), valuesSeen: v.length > 0 && v.every((x) => fitVals.has(x)), hasScoredValues: v.length > 0, nearDuplicate: nd.has(h.id) }
})
const tool = (s) => s.tool !== 'no_tool'
const n = (f) => split.filter(f).length
const report = {
  rows: rows.length, fit: fitIds.size, val: valIds.size, bySource: bySource(rows), filesMatchTrainJsonl: filesMatch,
  rowsFromWrongMassiveSplit: wrongSplit,
  massiveIdOverlapWithHeldoutOrDev: idOverlap,
  [`heldout${NAME}RequestInTrainingRows`]: heldSwInTrain,
  heldoutEnglishRequestInTrainingRows: heldEnInTrain,
  devRequestInTrainingRows: devInTrain,
  nearDuplicates: {
    rule: 'token Jaccard >= 0.8 or character similarity >= 0.9 to a training row of the same language',
    [`heldout${NAME}`]: { count: ndSw.length, byClosestSource: bySource(ndSw), byTool: ndSw.reduce((m, x) => { m[x.tool] = (m[x.tool] || 0) + 1; return m }, {}), cases: ndSw },
    heldoutEnglish: { count: ndEn.length, byClosestSource: bySource(ndEn), cases: ndEn }
  },
  seenSplit: {
    against: `${NAME} rows of train_fit (real, synthetic and no-tool)`,
    toolCases: n(tool), templateSeen: n((s) => tool(s) && s.templateSeen), templateUnseen: n((s) => tool(s) && !s.templateSeen),
    templateSeenInRealRowsOnly: n((s) => tool(s) && s.templateSeenInRealRows),
    valuesSeen: n((s) => tool(s) && s.hasScoredValues && s.valuesSeen), valuesUnseen: n((s) => tool(s) && s.hasScoredValues && !s.valuesSeen), noScoredValues: n((s) => tool(s) && !s.hasScoredValues)
  }
}
report.pass = filesMatch && wrongSplit.length === 0 && idOverlap.length === 0 && heldSwInTrain.length === 0 && heldEnInTrain.length === 0 && devInTrain.length === 0
const OUT = NL.out
mkdirSync(OUT, { recursive: true })
writeFileSync(`${OUT}/overlap-check.json`, JSON.stringify(report, null, 2))
writeFileSync(`${OUT}/seen-split.json`, JSON.stringify(split, null, 2))
const s = report.seenSplit
console.log(`night data${L === 'sw' ? '' : ` (${LOC})`}: ${rows.length} rows (fit ${fitIds.size}, val ${valIds.size}) ${JSON.stringify(report.bySource)}; files match: ${filesMatch}`)
console.log(`rows from the wrong MASSIVE split ${wrongSplit.length}; MASSIVE ids shared with held-out or dev ${idOverlap.length}`)
console.log(`held-out requests found in training rows: ${NAME} ${heldSwInTrain.length}, English ${heldEnInTrain.length}; dev requests ${devInTrain.length}`)
console.log(`near duplicates: held-out ${NAME} ${ndSw.length} ${JSON.stringify(bySource(ndSw))}, held-out English ${ndEn.length} ${JSON.stringify(bySource(ndEn))}`)
console.log(`tool cases ${s.toolCases}: template seen ${s.templateSeen} (in real rows ${s.templateSeenInRealRowsOnly}) / unseen ${s.templateUnseen}; values seen ${s.valuesSeen} / unseen ${s.valuesUnseen} / no scored values ${s.noScoredValues}`)
console.log(report.pass ? 'overlap check passed' : 'overlap check FAILED')
process.exit(report.pass ? 0 : 1)
