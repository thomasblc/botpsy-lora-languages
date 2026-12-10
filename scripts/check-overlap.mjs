// Leakage and overlap checks for one locale (v2 protocol), no model needed.
//   1. train rows come from MASSIVE's train split, dev cases from dev, held-out from test;
//      no MASSIVE id is shared between train, dev and held-out
//   2. no held-out utterance (locale or en-US twin) equals, after normalising (lower
//      case, punctuation and spacing removed), an utterance of the locale's whole MASSIVE
//      train split or of our training rows
//   3. near duplicates (reported): held-out utterances with token Jaccard >= 0.8 or
//      character similarity >= 0.9 to a training row
//   4. seen vs unseen (reported, used to split the results): a held-out case is
//      "template seen" when its slot-masked utterance ("weka kengele saa [time]") is the
//      template of a row the adapter trained on, and "values seen" when every scored
//      argument value (tool.argument=value) appears in those rows
// Writes results/v2/<locale>/overlap-check.json and results/v2/<locale>/seen-split.json.
// Exit code 1 if check 1 or 2 fails.
//
// Usage: node scripts/check-overlap.mjs [--locale sw-KE]
import { writeFileSync, mkdirSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'
import { readLocale, readJsonl, normUtt, template } from '../lib/massive.mjs'

const LOCALE = arg('locale', 'sw-KE')
const massive = readLocale(LOCALE)
const partition = new Map(massive.map((r) => [r.id, r.partition]))
const massiveTrainUtts = new Set(massive.filter((r) => r.partition === 'train').map((r) => normUtt(r.utt)))
const massiveTrainTemplates = new Set(massive.filter((r) => r.partition === 'train').map((r) => template(r.annot_utt)))

const train = readJsonl(`${RECIPE_DIR}/data/${LOCALE}/train.jsonl`)
const fitIds = new Set(readJsonl(`${RECIPE_DIR}/data/${LOCALE}/train_fit.jsonl`).map((r) => r.id))
const fit = train.filter((r) => fitIds.has(r.id))
const dev = readJsonl(`${RECIPE_DIR}/data/${LOCALE}/dev.jsonl`)
const held = readJsonl(`${RECIPE_DIR}/data/heldout/${LOCALE}.jsonl`)
const heldEn = readJsonl(`${RECIPE_DIR}/data/heldout/en-US.jsonl`)

const wrongSplit = [
  ...train.filter((r) => partition.get(r.massive_id) !== 'train').map((r) => `train ${r.id}`),
  ...dev.filter((r) => partition.get(r.massive_id) !== 'dev').map((r) => `dev ${r.id}`),
  ...held.filter((r) => partition.get(r.massive_id) !== 'test').map((r) => `held-out ${r.id}`)
]
const ids = (xs) => new Set(xs.map((r) => r.massive_id))
const tIds = ids(train); const dIds = ids(dev); const hIds = ids(held)
const idOverlap = [...hIds].filter((i) => tIds.has(i) || dIds.has(i)).concat([...dIds].filter((i) => tIds.has(i)))
const enParallel = heldEn.length === held.length && heldEn.every((r, i) => r.massive_id === held[i].massive_id)

const trainUtts = new Set(train.map((r) => normUtt(r.request)))
const heldInMassiveTrain = held.filter((r) => massiveTrainUtts.has(normUtt(r.request))).map((r) => r.id)
const heldInTrainRows = held.filter((r) => trainUtts.has(normUtt(r.request))).map((r) => r.id)
const heldEnInTrainRows = heldEn.filter((r) => trainUtts.has(normUtt(r.request))).map((r) => r.id)
const devInTrainRows = dev.filter((r) => trainUtts.has(normUtt(r.request))).map((r) => r.id)

// near duplicates
const toks = (s) => new Set(normUtt(s).split(' ').filter(Boolean))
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
const trainT = train.map((r) => ({ id: r.id, t: toks(r.request), n: normUtt(r.request) }))
const nearDup = []
for (const h of held) {
  const ht = toks(h.request); const hn = normUtt(h.request)
  let bestJ = { v: 0 }; let bestS = { v: 0 }
  for (const t of trainT) {
    const j = jaccard(ht, t.t); if (j > bestJ.v) bestJ = { v: j, id: t.id }
    if (Math.abs(hn.length - t.n.length) <= hn.length * 0.2) { const s = sim(hn, t.n); if (s > bestS.v) bestS = { v: s, id: t.id } }
  }
  if (bestJ.v >= 0.8 || bestS.v >= 0.9) nearDup.push({ id: h.id, request: h.request, jaccard: Number(bestJ.v.toFixed(2)), similarity: Number(bestS.v.toFixed(2)), closest: bestJ.v >= bestS.v ? bestJ.id : bestS.id })
}

// seen vs unseen, against the rows the adapter trained on (train_fit)
const vals = (calls) => calls.flatMap((c) => Object.entries(c.arguments).filter(([k]) => k !== 'query').map(([k, v]) => `${c.name}.${k}=${normUtt(v)}`))
const fitTemplates = new Set(fit.map((r) => template(r.annot_utt)))
const fitVals = new Set(fit.flatMap((r) => vals(r.calls)))
const split = held.map((h) => {
  const v = vals(h.expected_calls)
  return {
    id: h.id,
    tool: h.category,
    templateSeen: fitTemplates.has(template(h.annot_utt)),
    templateInMassiveTrainSplit: massiveTrainTemplates.has(template(h.annot_utt)),
    valuesSeen: v.length > 0 && v.every((x) => fitVals.has(x)),
    hasScoredValues: v.length > 0,
    nearDuplicate: nearDup.some((d) => d.id === h.id)
  }
})
const count = (f) => split.filter(f).length
const tool = (s) => s.tool !== 'no_tool'
const report = {
  locale: LOCALE,
  trainRows: train.length, trainFitRows: fit.length, devCases: dev.length, heldoutCases: held.length,
  rowsFromWrongMassiveSplit: wrongSplit,
  massiveIdOverlap: idOverlap,
  englishIdsParallel: enParallel,
  heldoutUtteranceInMassiveTrainSplit: heldInMassiveTrain,
  heldoutUtteranceInTrainRows: heldInTrainRows,
  heldoutEnglishUtteranceInTrainRows: heldEnInTrainRows,
  devUtteranceInTrainRows: devInTrainRows,
  nearDuplicates: { count: nearDup.length, rule: 'token Jaccard >= 0.8 or character similarity >= 0.9 to a training row', cases: nearDup },
  seenSplit: {
    against: 'train_fit rows (what the adapter trained on)',
    toolCases: count(tool),
    templateSeen: count((s) => tool(s) && s.templateSeen),
    templateUnseen: count((s) => tool(s) && !s.templateSeen),
    templateInWholeMassiveTrainSplit: count((s) => tool(s) && s.templateInMassiveTrainSplit),
    valuesSeen: count((s) => tool(s) && s.hasScoredValues && s.valuesSeen),
    valuesUnseen: count((s) => tool(s) && s.hasScoredValues && !s.valuesSeen),
    noScoredValues: count((s) => tool(s) && !s.hasScoredValues)
  }
}
// en-US (English control adapter): the shared held-out was filtered against the target locales'
// train splits, not against en-US's, so a few English held-out requests also occur in the en-US
// train split. build-massive.mjs drops them from the training rows; what must be zero for en-US is
// "in our train rows", so the whole-split count is reported but not fatal there.
if (LOCALE === 'en-US') report.note = 'held-out utterances found in the whole en-US train split are excluded from the training rows by build-massive.mjs; reported, not fatal'
report.pass = wrongSplit.length === 0 && idOverlap.length === 0 && enParallel && (LOCALE === 'en-US' || heldInMassiveTrain.length === 0) &&
  heldInTrainRows.length === 0 && heldEnInTrainRows.length === 0 && devInTrainRows.length === 0
const OUT = `${RECIPE_DIR}/results/v2/${LOCALE}`
mkdirSync(OUT, { recursive: true })
writeFileSync(`${OUT}/overlap-check.json`, JSON.stringify(report, null, 2))
writeFileSync(`${OUT}/seen-split.json`, JSON.stringify(split, null, 2))
const s = report.seenSplit
console.log(`${LOCALE}: train ${train.length} rows (fit ${fit.length}), dev ${dev.length}, held-out ${held.length}; rows from the wrong MASSIVE split ${wrongSplit.length}; id overlap ${idOverlap.length}; English ids parallel ${enParallel}`)
console.log(`held-out utterances in MASSIVE ${LOCALE} train split ${heldInMassiveTrain.length}, in our train rows ${heldInTrainRows.length}; English held-out in train rows ${heldEnInTrainRows.length}; dev in train rows ${devInTrainRows.length}`)
console.log(`near duplicates of a training row: ${nearDup.length} (${nearDup.map((d) => `${d.id} J=${d.jaccard} S=${d.similarity}`).join(', ') || 'none'})`)
console.log(`tool cases ${s.toolCases}: template seen ${s.templateSeen} / unseen ${s.templateUnseen} (in the whole MASSIVE train split: ${s.templateInWholeMassiveTrainSplit}); values seen ${s.valuesSeen} / unseen ${s.valuesUnseen} / no scored values ${s.noScoredValues}`)
console.log(report.pass ? 'overlap check passed' : 'overlap check FAILED')
process.exit(report.pass ? 0 : 1)
