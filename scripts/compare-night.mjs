// Night run comparison: one Swahili adapter trained on far more Swahili (real, synthetic, some
// English and a few no-tool rows; scripts/build-night.mjs), compact prompt, no translator at
// inference, against what was measured before on the same shared held-out set.
// Semantic accuracy on the 327 tool cases, 95% Wilson intervals, exact two-sided McNemar tests on
// the discordant pairs and the paired difference with an approximate 95% interval (paired Wald),
// as in scripts/compare-extra.mjs.
//
// Writes results/v2/night/COMPARE.md, compare.json and SECTION.md (the "Night run" section).
// --write-docs also puts SECTION.md into README.md (before "## Limitations") and
// results/SUMMARY.md (before "## Earlier runs (superseded)"), replacing an earlier "## Night run"
// section, so a rerun does not duplicate it. scripts/summary.mjs keeps it when it rebuilds SUMMARY.md.
//
// Amharic (--locale am-ET or LOCALE=am-ET): reads results/v2/night-am-ET/ and the Amharic runs
// of results/v2/am-ET/, writes the section "## Night run, Amharic", which --write-docs puts
// before "## Limitations" and "## Earlier runs (superseded)" too, so after the Swahili section,
// replacing only an earlier Amharic section: the Swahili one is never touched. The base model
// on the English twins with the compact prompt is the same configuration in both night runs, so
// the Amharic comparison reads the Swahili night run's base-compact-en.json (run-night.sh does not
// run it again).
//
// Usage: node scripts/compare-night.mjs [--locale sw-KE|am-ET] [--write-docs]
//        [--dir results/v2/night] [--out-dir <dir>] [--readme README.md] [--summary results/SUMMARY.md]
//        (overrides, for tests: --dir is where the night results are read, --out-dir where
//        COMPARE.md, compare.json and SECTION.md are written, by default --dir)
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { resolve } from 'node:path'
import { arg, flag } from '../lib/sys.mjs'
import { wilson, mcnemar } from '../lib/score.mjs'
import { nightLocale } from '../lib/night.mjs'

const NL = nightLocale()
const LOC = NL.locale; const LG = NL.lang; const LN = NL.name; const SW = LG === 'sw'
const V2 = `${RECIPE_DIR}/results/v2`
const N = arg('dir', '') ? resolve(arg('dir')) : `${V2}/${NL.dir}`
const W = arg('out-dir', '') ? resolve(arg('out-dir')) : N
mkdirSync(W, { recursive: true })
const v2Rows = (() => { try { return JSON.parse(readFileSync(`${V2}/build-stats-${LOC}.json`, 'utf8')).train.fit } catch { return 325 } })()
const load = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null)
const fmtP = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3))
const tool = (d) => d.cases.filter((c) => c.expected.length > 0)
const r1 = (x) => Math.round(1000 * x) / 10

const R = {
  // held-out in the night locale's language (sw-KE or am-ET)
  baseCompact: load(`${N}/base-compact.json`),
  night: load(`${N}/night-adapter.json`),
  nightEn: load(`${N}/night-adapter-engold.json`),
  nightEither: load(`${N}/night-adapter-either.json`),
  ...(SW ? {} : { baseOff: load(`${V2}/${LOC}/base-off.json`) }),
  baseCtx: load(`${V2}/${LOC}/base-ctx.json`),
  swAdapter: load(`${V2}/${LOC}/adapter-off.json`),
  enCtrl: load(`${V2}/${LOC}/adapter-en-ctrl.json`),
  pipe: load(`${V2}/${LOC}/translate-afrislm-0.8b-q8-adapter-en-ctrl.json`),
  pipeSrc: load(`${V2}/${LOC}/translate-afrislm-0.8b-q8-adapter-en-ctrl-srcgold.json`),
  pipeEither: load(`${V2}/${LOC}/translate-afrislm-0.8b-q8-adapter-en-ctrl-either.json`),
  // English twins (base model, compact prompt: one configuration, run once in the Swahili night run)
  enBaseCompact: load(SW || existsSync(`${N}/base-compact-en.json`) ? `${N}/base-compact-en.json` : `${V2}/night/base-compact-en.json`),
  enNight: load(`${N}/night-adapter-en.json`),
  enBaseCtx: load(`${V2}/en-US/base-ctx.json`),
  enEnCtrl: load(`${V2}/en-US/adapter-en-ctrl.json`),
  enSwAdapter: load(`${V2}/${LOC}/adapter-off-en.json`)
}
const NAME = {
  baseCompact: ['BotPsy-0.8B (prompt-only control)', 'compact', 'source'],
  night: ['+ night adapter', 'compact', `source (${LG})`],
  nightEn: ['+ night adapter', 'compact', 'en-US twin'],
  nightEither: ['+ night adapter', 'compact', 'either'],
  baseOff: ['BotPsy-0.8B (prompt-only control)', 'default', 'source'],
  baseCtx: ['BotPsy-0.8B (prompt-only control)', 'context', 'source'],
  swAdapter: [`+ ${LN} adapter (v2, ${v2Rows} real rows)`, 'context', 'source'],
  enCtrl: ['+ English control adapter', 'context', 'source'],
  pipe: ['TranslatePsy-AfriSLM-0.8B, then + English control adapter', 'context', 'en-US twin'],
  pipeSrc: ['TranslatePsy-AfriSLM-0.8B, then + English control adapter', 'context', `source (${LG})`],
  pipeEither: ['TranslatePsy-AfriSLM-0.8B, then + English control adapter', 'context', 'either'],
  enBaseCompact: ['BotPsy-0.8B (prompt-only control)', 'compact', 'en'],
  enNight: ['+ night adapter', 'compact', 'en'],
  enBaseCtx: ['BotPsy-0.8B (prompt-only control)', 'context', 'en'],
  enEnCtrl: ['+ English control adapter', 'context', 'en'],
  enSwAdapter: [`+ ${LN} adapter (v2)`, 'context', 'en']
}
const webRight = (d) => tool(d).filter((c) => c.category === 'web_search' && c.correct).length
function stats (d) {
  if (!d) return null
  const s = d.summary
  return { n: s.toolCases, k: s.semantic, pct: s.semanticPct, ci: s.semanticCI95, strictPct: s.strictPct, rightToolPct: s.rightToolPct, clarifyPct: s.clarifyPct, joke: `${s.noToolCorrect}/${s.noToolCases}`, web: webRight(d), medianS: s.medianEndToEndMs != null ? s.medianEndToEndMs / 1000 : s.medianLatencyMs / 1000, peakRssGB: s.peakRssGB }
}
function pair (ka, kb, what, { noWeb = false } = {}) {
  const A = R[ka]; const B = R[kb]
  if (!A || !B) return null
  const mb = new Map(tool(B).map((c) => [c.id, c]))
  let onlyA = 0; let onlyB = 0; let both = 0; let neither = 0
  for (const c of tool(A)) {
    if (noWeb && c.category === 'web_search') continue
    const o = mb.get(c.id); if (!o) continue
    if (c.correct && o.correct) both++; else if (c.correct) onlyA++; else if (o.correct) onlyB++; else neither++
  }
  const n = both + onlyA + onlyB + neither
  const diff = (onlyB - onlyA) / n
  const se = Math.sqrt(Math.max(0, onlyA + onlyB - (onlyB - onlyA) ** 2 / n)) / n
  return { a: ka, b: kb, what, n, both, neither, onlyA, onlyB, p: mcnemar(onlyA, onlyB), diffPts: r1(diff), diffCI95: [r1(diff - 1.96 * se), r1(diff + 1.96 * se)] }
}
const pctOf = (k) => (R[k] ? R[k].summary.semanticPct : '?')
const PAIRS = [
  ['baseCompact', 'night', 'night adapter vs prompt-only control, same compact prompt (the training effect)'],
  ['swAdapter', 'night', `night adapter vs ${LN} adapter v2 (${v2Rows} real rows, context prompt)`],
  ['enCtrl', 'night', `night adapter vs English control adapter on ${LN} requests`],
  ['pipe', 'night', `night adapter (source gold) vs translate first + English control (en gold, the ${pctOf('pipe')}% headline)`],
  ['pipeSrc', 'night', 'night adapter vs translate first + English control, both on the source gold'],
  ['pipe', 'nightEn', 'night adapter vs translate first + English control, both on the en-US twin gold'],
  ['pipeEither', 'nightEither', 'night adapter vs translate first + English control, both on either gold'],
  ['baseCompact', 'night', 'training effect, without the 39 web_search cases', { noWeb: true }],
  ['swAdapter', 'night', `night adapter vs ${LN} adapter v2, without web_search`, { noWeb: true }],
  ['enCtrl', 'night', 'night adapter vs English control adapter, without web_search', { noWeb: true }],
  ['pipe', 'night', 'night adapter (source gold) vs translate first (en gold), without web_search', { noWeb: true }],
  ['pipeEither', 'nightEither', 'night adapter vs translate first, both on either gold, without web_search', { noWeb: true }],
  ['enBaseCompact', 'enNight', 'English twins: night adapter vs prompt-only control, compact prompt'],
  ['enEnCtrl', 'enNight', 'English twins: night adapter vs English control adapter'],
  ['enSwAdapter', 'enNight', `English twins: night adapter vs ${LN} adapter v2`]
]
const pairs = PAIRS.map(([a, b, w, o]) => pair(a, b, w, o)).filter(Boolean)

// seen vs unseen (results/v2/night/seen-split.json, against the night training rows)
const split = load(`${N}/seen-split.json`)
const splitRows = []
if (split) {
  const by = new Map(split.map((s) => [s.id, s]))
  for (const k of ['baseCompact', 'night', 'swAdapter', 'pipe']) {
    const d = R[k]; if (!d) continue
    const tc = tool(d)
    const g = (f) => { const xs = tc.filter((c) => by.get(c.id) && f(by.get(c.id))); const kk = xs.filter((c) => c.correct).length; return { k: kk, n: xs.length, pct: xs.length ? r1(kk / xs.length) : null } }
    splitRows.push({ key: k, templateSeen: g((s) => s.templateSeen), templateUnseen: g((s) => !s.templateSeen), valuesSeen: g((s) => s.hasScoredValues && s.valuesSeen), valuesUnseen: g((s) => s.hasScoredValues && !s.valuesSeen), nearDuplicate: g((s) => s.nearDuplicate), notNearDuplicate: g((s) => !s.nearDuplicate) })
  }
}
// per tool
const toolsList = R.night ? [...new Set(tool(R.night).map((c) => c.category))].sort() : []
const perTool = toolsList.map((t) => ({ tool: t, ...Object.fromEntries(['baseCompact', 'night', 'swAdapter', 'enCtrl', 'pipe', 'pipeEither'].map((k) => [k, R[k] ? `${tool(R[k]).filter((c) => c.category === t && c.correct).length}/${tool(R[k]).filter((c) => c.category === t).length}` : '-'])) }))

// training and data
const build = load(`${N}/build-stats.json`)
const overlap = load(`${N}/overlap-check.json`)
const trainFile = existsSync(N) ? readdirSync(N).filter((f) => /^train-.*\.json$/.test(f)).sort().at(-1) : null
const train = trainFile ? load(`${N}/${trainFile}`) : null
const choice = load(`${N}/epoch-choice.json`)
const tokens = load(`${N}/prompt-tokens.json`)

const S = Object.fromEntries(Object.keys(R).map((k) => [k, stats(R[k])]))
const pc = (s) => (s ? `${s.pct}% (${s.k}/${s.n}), ${s.ci[0]} to ${s.ci[1]}` : 'not run')
const row = (k) => { const s = S[k]; const [m, p, g] = NAME[k]; return s ? `| ${m} | ${p} | ${g} | ${pc(s)} | ${s.strictPct}% | ${s.rightToolPct}% | ${s.clarifyPct}% | ${s.web}/39 | ${s.joke} | ${s.medianS.toFixed(2)} s |` : `| ${m} | ${p} | ${g} | not run | | | | | | |` }
const fmtPair = (p) => `| ${p.what} | ${p.a} | ${p.b} | ${p.onlyA} | ${p.onlyB} | ${p.both} | ${p.neither} | ${p.diffPts > 0 ? '+' : ''}${p.diffPts} (${p.diffCI95[0]} to ${p.diffCI95[1]}) | ${fmtP(p.p)} |`
const get = (a, b, noWeb = false) => pairs.find((p) => p.a === a && p.b === b && (noWeb ? /without/.test(p.what) : !/without/.test(p.what)))

const L = [`# Night run: one ${LN} adapter, no translator at inference`, '',
  'Shared held-out: 327 tool cases and 9 joke requests (no tool), the same MASSIVE ids as every other run. Semantic accuracy on the tool cases, 95% Wilson intervals; paired tests: exact two-sided McNemar on the discordant pairs, difference B minus A in points with an approximate 95% interval (paired Wald). Greedy decoding, thinking off, one training seed. The night adapter and its control use the compact prompt (tools written in the prompt text, about 350 tokens instead of 1,400; answer parsed by the SDK\'s own qwen35 parser); the earlier runs use the context prompt with native tools.', '',
  `Gold: source = the ${LN} MASSIVE values; en-US twin = the values of the English twin of the same id; either = correct under one of the two. The night adapter answers in ${LN} and is scored on all three, so it can be set against the translate-first pipeline on the same gold.`, '',
  `## ${LN} requests`, '',
  '| Model | Prompt | Gold | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | web_search right | Joke requests, no tool | Median latency |', '|---|---|---|---|---|---|---|---|---|---|',
  ...['baseCompact', 'night', 'nightEn', 'nightEither', ...(SW ? [] : ['baseOff']), 'baseCtx', 'swAdapter', 'enCtrl', 'pipe', 'pipeSrc', 'pipeEither'].map(row), '',
  'Latency of the translate-first rows is end to end (translation plus tool call). web_search is scored on the tool name only.' + (SW ? '' : ' The English twins of the base model with the compact prompt are the Swahili night run\'s base-compact-en.json (the same configuration, not run twice).'), '',
  '## English twins', '',
  '| Model | Prompt | Gold | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | web_search right | Joke requests, no tool | Median latency |', '|---|---|---|---|---|---|---|---|---|---|',
  ...['enBaseCompact', 'enNight', 'enBaseCtx', 'enEnCtrl', 'enSwAdapter'].map(row), '',
  '## Paired tests (semantic, tool cases)', '',
  '| Comparison | A | B | Only A right | Only B right | Both | Neither | B minus A, points (approx. 95% CI) | p |', '|---|---|---|---|---|---|---|---|---|',
  ...pairs.map(fmtPair), '',
  `## Per tool (semantic, ${LN} requests)`, '',
  `| Tool | Control, compact | Night adapter | ${LN} adapter v2 | English control adapter | Translate first + English control (en gold) | Same, either gold |`, '|---|---|---|---|---|---|---|',
  ...perTool.map((t) => `| ${t.tool} | ${t.baseCompact} | ${t.night} | ${t.swAdapter} | ${t.enCtrl} | ${t.pipe} | ${t.pipeEither} |`), '']
if (splitRows.length) {
  L.push('## Seen vs unseen in the night training rows (semantic, tool cases)', '',
    `Template seen: the slot-masked ${LN} request is the template of a ${LN} training row (real or synthetic). Values seen: every scored value appears in those rows. Near duplicate: token Jaccard at least 0.8 or character similarity at least 0.9 to a ${LN} training row (scripts/check-overlap-night.mjs).`, '',
    '| Model | Template seen | Template unseen | Values seen | Values unseen | Near duplicate | Not a near duplicate |', '|---|---|---|---|---|---|---|',
    ...splitRows.map((r) => `| ${NAME[r.key][0]}${r.key === 'pipe' ? ' (en gold)' : ''} | ${['templateSeen', 'templateUnseen', 'valuesSeen', 'valuesUnseen', 'nearDuplicate', 'notNearDuplicate'].map((k) => `${r[k].pct ?? '-'}% (${r[k].k}/${r[k].n})`).join(' | ')} |`), '')
}
if (build) {
  const b = build
  L.push('## Data', '',
    '| Source | Rows in training (fit) | Notes |', '|---|---|---|',
    `| ${LN}, real (MASSIVE ${LOC} train) | ${b.fit.bySource[NL.src.real] || 0} | all ${b[`${LG}Real`].available} rows that pass the filters, minus ${b[`${LG}Real`].val} kept for validation loss |`,
    `| ${LN}, synthetic (en-US train, translated by TranslatePsy-AfriSLM-0.8B) | ${b.fit.bySource[NL.src.synthetic] || 0} | ${b.synthetic.survived} of ${b.synthetic.translated} translated rows survived the checks (${b.synthetic.survivalPct}%); ${b.synthetic.selectedNewRequests} new requests, ${b.synthetic.selectedSecondRenderings} second renderings of a request whose human ${LN} is also trained on |`,
    `| English, real (MASSIVE en-US train) | ${b.fit.bySource['en-real'] || 0} | ${b.fit.enSharePct}% of the mix |`,
    `| ${LN}, no tool (joke requests, riddle reply) | ${b.fit.bySource[NL.src.noTool] || 0} | ${SW ? 'reply written by the experimenter' : 'English riddle by the experimenter, machine-translated'} |`,
    `| Total | ${b.fit.rows} | synthetic share ${b.fit.syntheticSharePct}%; validation ${b.val.rows} real ${LN} rows${b.lengthCap ? `; ${b.lengthCap.dropped.length} rows over ${b.lengthCap.maxTokens} tokens dropped before training (${Object.entries(b.lengthCap.dropped.reduce((m, d) => { m[d.source] = (m[d.source] || 0) + 1; return m }, {})).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''} |`, '')
}
if (overlap) L.push(`Overlap check (scripts/check-overlap-night.mjs): ${overlap.pass ? 'passed' : 'FAILED'}. MASSIVE ids shared with held-out or dev: ${overlap.massiveIdOverlapWithHeldoutOrDev.length}; held-out requests found in training rows: ${LN} ${overlap[`heldout${LN}RequestInTrainingRows`].length}, English ${overlap.heldoutEnglishRequestInTrainingRows.length}; dev requests ${overlap.devRequestInTrainingRows.length}. Near duplicates of a held-out request: ${LN} ${overlap.nearDuplicates[`heldout${LN}`].count} (${Object.entries(overlap.nearDuplicates[`heldout${LN}`].byClosestSource).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}), English ${overlap.nearDuplicates.heldoutEnglish.count}.`, '')
if (train) {
  L.push('## Training', '', '| Training | Value |', '|---|---|',
    `| Rows | ${train.trainRowsInFile} train (${Object.entries(train.rowsBySource?.train || {}).map(([k, v]) => `${k} ${v}`).join(', ')}), ${train.valRowsInFile} validation |`,
    `| Prompt | compact${tokens ? ` (system prompt ${tokens.systemTokens.compact} tokens instead of ${tokens.systemTokens.context}; median row ${tokens.rowTokens.compact.median} tokens instead of ${tokens.rowTokens.context.median})` : ''} |`,
    `| Context length | ${train.tokenLengths?.contextLength} tokens (longest row at most ${train.tokenLengths?.longestRowTokensUpperBound}), ${train.tokenLengths?.contextLength / 128} steps of 128 tokens per row |`,
    `| Rows skipped as too long | ${train.dataset?.conversationsSkippedTooLong ?? '?'} |`,
    `| Epochs, learning rate, LoRA rank, batch | ${train.options?.numberOfEpochs} (cosine, 5% warmup), ${train.options?.learningRate}, ${train.options?.loraRank} (alpha ${train.options?.loraAlpha}), one optimizer step per row |`,
    `| Per-row loss | first 10 ${JSON.stringify(train.rowLoss?.first10)}, median ${train.rowLoss?.median}, max ${train.rowLoss?.max}, median of the last 10 ${train.rowLoss?.last10Median} |`,
    `| Epoch chosen on MASSIVE ${LOC} dev | ${choice ? `${choice.chosen.epoch} (${choice.dev.map((d) => `epoch ${d.epoch}: ${d.semantic}/${d.toolCases}`).join(', ')})` : '?'} |`,
    `| Training wall time | ${train.trainWallS ? (train.trainWallS / 60).toFixed(1) + ' min' : '?'} |`,
    `| Peak memory (process tree) | ${train.peakRssGB} GB, swap added ${train.peakSwapAddedGB} GB |`,
    `| Adapter | ${train.adapterMB} MB, ${(choice?.chosen?.adapter || '').replace(RECIPE_DIR + '/', '')} |`, '')
}

// ---------- the "Night run" section for README.md and SUMMARY.md: numbers only ----------
const sec = [SW ? '## Night run' : `## Night run, ${LN}`, '']
if (S.night) {
  const p0 = get('baseCompact', 'night'); const p1 = get('swAdapter', 'night'); const p2 = get('enCtrl', 'night'); const p3 = get('pipe', 'night'); const p4 = get('pipeEither', 'nightEither'); const p5 = get('pipe', 'nightEn')
  const b = build
  sec.push(`One BotPsy-0.8B adapter trained on ${b ? `${b.fit.rows} rows: ${b.fit.bySource[NL.src.real] || 0} real ${LN}, ${b.fit.bySource[NL.src.synthetic] || 0} synthetic ${LN} (en-US MASSIVE train rows translated offline by TranslatePsy-AfriSLM-0.8B, ${b.synthetic.survivalPct}% of translated rows kept), ${b.fit.bySource['en-real'] || 0} English and ${b.fit.bySource[NL.src.noTool] || 0} joke requests with a plain reply` : 'the night mix'}, with a compact prompt (tools in the prompt text). No translator at inference. Same held-out set, thinking off, measured ${(R.night.startedAt || '').slice(0, 10)}.`, '',
    '| Requests in | Model | Gold | Semantic, tool cases (95% CI) | Right tool | web_search right | Joke requests | Median latency |', '|---|---|---|---|---|---|---|---|',
    ...[[LN, 'baseCompact'], [LN, 'night'], [LN, 'nightEither'], [LN, 'swAdapter'], [LN, 'enCtrl'], [LN, 'pipe'], [LN, 'pipeEither'], ['English', 'enNight'], ['English', 'enEnCtrl']].filter(([, k]) => S[k]).map(([l, k]) => `| ${l} | ${NAME[k][0].replace(/ \((prompt-only control)\)$/, ', $1')}${NAME[k][1] === 'compact' ? ', compact prompt' : ''} | ${NAME[k][2]} | ${pc(S[k])} | ${S[k].rightToolPct}% | ${S[k].web}/39 | ${S[k].joke} | ${S[k].medianS.toFixed(2)} s |`), '')
  const line = (p, txt) => p ? `- ${txt}: ${p.diffPts > 0 ? '+' : ''}${p.diffPts} points (${p.diffCI95[0]} to ${p.diffCI95[1]}); ${p.onlyB} cases right only with the night adapter, ${p.onlyA} only with the other, p ${p.p < 0.001 ? '< 0.001' : '= ' + p.p.toFixed(3)}.` : null
  sec.push(...[
    line(p0, 'Against the prompt-only control with the same compact prompt'),
    line(p1, `Against the ${LN} adapter v2 (${v2Rows} real rows, ${pctOf('swAdapter')}%)`),
    line(p2, `Against the English control adapter on ${LN} requests (${pctOf('enCtrl')}%)`),
    line(p3, `Against translate first + English control adapter (${pctOf('pipe')}%, en gold; night adapter on the source gold)`),
    line(p5, 'Same comparison, both on the en-US twin gold'),
    line(p4, `Same comparison, both on either gold (pipeline ${pctOf('pipeEither')}%)`),
    line(get('pipe', 'night', true), 'Night adapter vs translate first, without the 39 web_search cases'),
    line(get('enEnCtrl', 'enNight'), `English twins, against the English control adapter (${pctOf('enEnCtrl')}%)`)
  ].filter(Boolean), '', `Details, per tool and seen vs unseen: \`results/v2/${NL.dir}/COMPARE.md\`. Data notes and hand check of 20 synthetic rows: \`results/v2/${NL.dir}/DATA-NOTES.md\`.`, '')
} else sec.push(SW ? 'Not run yet: `bash battery-guard.sh bash run-night.sh full` (plan and estimate: `logs/v2/ESTIMATE-night.txt`).' : `Not run yet: \`LOCALE=${LOC} BATTERY_LOG=logs/v2/${NL.dir}/battery.log bash battery-guard.sh bash run-night.sh full\` (plan and estimate: \`logs/v2/ESTIMATE-${NL.dir}.txt\`).`, '')

writeFileSync(`${W}/COMPARE.md`, L.join('\n') + '\n')
writeFileSync(`${W}/SECTION.md`, sec.join('\n') + '\n')
writeFileSync(`${W}/compare.json`, JSON.stringify({ stats: S, pairs, perTool, split: splitRows }, null, 2))
console.log(L.join('\n'))

if (flag('write-docs')) {
  const insert = (file, before) => {
    let t = readFileSync(file, 'utf8')
    // remove an earlier section of this locale only: "## Night run" (Swahili) never matches
    // "## Night run, Amharic" and the other way round
    t = t.replace(SW ? /^## Night run\n[\s\S]*?(?=^## )/m : new RegExp(`^## Night run, ${LN}\\n[\\s\\S]*?(?=^## )`, 'm'), '')
    const i = t.indexOf(before)
    t = i >= 0 ? t.slice(0, i) + sec.join('\n') + '\n' + t.slice(i) : t + '\n' + sec.join('\n') + '\n'
    writeFileSync(file, t)
    console.log(`night section${SW ? '' : ` (${LN})`} written into ${file.replace(RECIPE_DIR + '/', '')}`)
  }
  insert(arg('readme', '') ? resolve(arg('readme')) : `${RECIPE_DIR}/README.md`, '## Limitations')
  insert(arg('summary', '') ? resolve(arg('summary')) : `${RECIPE_DIR}/results/SUMMARY.md`, '## Earlier runs (superseded)')
}
