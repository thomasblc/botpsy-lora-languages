// Compares the v2 configurations of one locale on the shared held-out: results table
// with 95% Wilson intervals, paired exact McNemar tests and per-case flips (semantic
// score, tool cases), and the adapter's results split by template and values seen in
// training vs unseen (scripts/check-overlap.mjs).
// Writes results/v2/<locale>/COMPARE.md and compare.json.
//
// Usage: node scripts/compare.mjs [--locale sw-KE]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'
import { wilson, mcnemar } from '../lib/score.mjs'
import { LANG, LANG_NAME } from '../lib/massive.mjs'

const LOCALE = arg('locale', 'sw-KE')
const lang = LANG_NAME[LANG[LOCALE]]
const DIR = `${RECIPE_DIR}/results/v2/${LOCALE}`
const EN = `${RECIPE_DIR}/results/v2/en-US`
const load = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null)

// name, file, requests language, model, prompt, thinking
export const CONFIGS = [
  ['base-off', `${DIR}/base-off.json`, lang, 'Base', 'default', 'off'],
  ['base-think', `${DIR}/base-think.json`, lang, 'Base', 'default', 'on (512)'],
  ['base-ctx', `${DIR}/base-ctx.json`, lang, 'Base', 'context', 'off'],
  ['adapter-off', `${DIR}/adapter-off.json`, lang, '+ LoRA', 'context', 'off'],
  ['adapter-think', `${DIR}/adapter-think.json`, lang, '+ LoRA', 'context', 'on (512)'],
  ['en-base-off', `${EN}/base-off.json`, 'English', 'Base', 'default', 'off'],
  ['en-base-ctx', `${EN}/base-ctx.json`, 'English', 'Base', 'context', 'off'],
  ['en-adapter-off', `${DIR}/adapter-off-en.json`, 'English', '+ LoRA', 'context', 'off']
]
const PAIRS = [
  ['base-ctx', 'adapter-off', 'adapter vs prompt-only control (same prompt, thinking off): the training effect'],
  ['base-off', 'adapter-off', 'adapter vs base as shipped (thinking off)'],
  ['base-think', 'adapter-think', 'adapter vs base, thinking on'],
  ['base-off', 'base-ctx', 'context prompt alone'],
  ['base-off', 'base-think', 'thinking alone'],
  ['adapter-off', 'adapter-think', 'thinking on the adapter'],
  ['en-base-ctx', 'en-adapter-off', 'English regression (same prompt)'],
  ['en-base-off', 'en-adapter-off', 'English regression vs base as shipped']
]

const runs = Object.fromEntries(CONFIGS.map(([name, f, ...rest]) => [name, { name, file: f, meta: rest, data: load(f) }]))
const toolCases = (d) => d.cases.filter((c) => c.expected.length > 0)
const row = (name) => {
  const r = runs[name]; const d = r.data
  if (!d) return null
  const s = d.summary
  return { name, requests: r.meta[0], model: r.meta[1], prompt: r.meta[2], thinking: r.meta[3], n: s.toolCases, semantic: s.semantic, semanticPct: s.semanticPct, ci: s.semanticCI95, strict: s.strict, strictPct: s.strictPct, strictCI: s.strictCI95, rightToolPct: s.rightToolPct, clarifyPct: s.clarifyPct, clarify: s.outcomes.clarify, saysNoLanguage: s.saysNoLanguage, noTool: `${s.noToolCorrect}/${s.noToolCases}`, medianS: s.medianLatencyMs / 1000, p90S: s.p90LatencyMs / 1000, partial: d.partial }
}
const table = CONFIGS.map(([n]) => row(n)).filter(Boolean)

function pair (a, b) {
  const A = runs[a].data; const B = runs[b].data
  if (!A || !B) return null
  const mb = new Map(toolCases(B).map((c) => [c.id, c]))
  let onlyA = 0; let onlyB = 0; let both = 0; let neither = 0; const gained = []; const lost = []
  for (const c of toolCases(A)) {
    const o = mb.get(c.id); if (!o) continue
    if (c.correct && o.correct) both++
    else if (c.correct) { onlyA++; lost.push(c.id) } else if (o.correct) { onlyB++; gained.push(c.id) } else neither++
  }
  return { a, b, n: both + onlyA + onlyB + neither, both, neither, onlyA, onlyB, p: mcnemar(onlyA, onlyB), gained, lost }
}
const pairs = PAIRS.map(([a, b, what]) => { const p = pair(a, b); return p && { ...p, what } }).filter(Boolean)

// seen / unseen split
const split = load(`${DIR}/seen-split.json`)
const splitRows = []
if (split) {
  const bySeen = new Map(split.map((s) => [s.id, s]))
  for (const name of ['base-ctx', 'adapter-off', 'base-off']) {
    const d = runs[name].data; if (!d) continue
    const tc = toolCases(d)
    const grp = (f) => { const xs = tc.filter((c) => bySeen.get(c.id) && f(bySeen.get(c.id))); const k = xs.filter((c) => c.correct).length; return { k, n: xs.length, pct: xs.length ? Math.round(1000 * k / xs.length) / 10 : null, ci: wilson(k, xs.length) } }
    splitRows.push({ name, templateSeen: grp((s) => s.templateSeen), templateUnseen: grp((s) => !s.templateSeen), valuesSeen: grp((s) => s.hasScoredValues && s.valuesSeen), valuesUnseen: grp((s) => s.hasScoredValues && !s.valuesSeen), noScoredValues: grp((s) => !s.hasScoredValues) })
  }
}

const fmtP = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3))
const lines = [`# ${LOCALE} v2 comparison`, '',
  `Shared held-out: ${table[0]?.n ?? '?'} tool cases (MASSIVE test ids that survive the filters in sw-KE, am-ET and es-ES) plus 9 no-tool joke requests reported apart. Semantic = right tool (or an adjudicated alternative) with every expected argument meaning the same thing; strict = MASSIVE slot value word for word. 95% Wilson intervals.`, '',
  '| Configuration | Requests | Model | Prompt | Thinking | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | Joke requests, no tool | Median latency |',
  '|---|---|---|---|---|---|---|---|---|---|---|',
  ...table.map((r) => `| ${r.name}${r.partial ? ' (partial)' : ''} | ${r.requests} | ${r.model} | ${r.prompt} | ${r.thinking} | ${r.semanticPct}% (${r.semantic}/${r.n}), ${r.ci[0]} to ${r.ci[1]} | ${r.strictPct}% | ${r.rightToolPct}% | ${r.clarifyPct}% | ${r.noTool} | ${r.medianS.toFixed(2)} s |`), '',
  '## Paired tests (semantic, tool cases)', '',
  'Exact two-sided McNemar test on the discordant pairs.', '',
  '| Comparison | A | B | Only A right | Only B right | Both | Neither | p |', '|---|---|---|---|---|---|---|---|',
  ...pairs.map((p) => `| ${p.what} | ${p.a} | ${p.b} | ${p.onlyA} | ${p.onlyB} | ${p.both} | ${p.neither} | ${fmtP(p.p)} |`), '']
const main = pairs.find((p) => p.a === 'base-ctx' && p.b === 'adapter-off')
if (main) lines.push('Per-case flips, prompt-only control to adapter:', '', `- fixed by the adapter (${main.gained.length}): ${main.gained.join(', ') || 'none'}`, `- broken by the adapter (${main.lost.length}): ${main.lost.join(', ') || 'none'}`, '')
const enMain = pairs.find((p) => p.a === 'en-base-ctx' && p.b === 'en-adapter-off')
if (enMain) lines.push('Per-case flips on the English twins, prompt-only control to adapter:', '', `- fixed (${enMain.gained.length}): ${enMain.gained.join(', ') || 'none'}`, `- broken (${enMain.lost.length}): ${enMain.lost.join(', ') || 'none'}`, '')
if (splitRows.length) {
  lines.push('## Seen vs unseen in training (semantic, tool cases)', '',
    'Template seen: the slot-masked request is the template of a row the adapter trained on. Values seen: every scored argument value appears in those rows. web_search cases have no scored values.', '',
    '| Configuration | Template seen | Template unseen | Values seen | Values unseen | No scored values |', '|---|---|---|---|---|---|',
    ...splitRows.map((r) => `| ${r.name} | ${['templateSeen', 'templateUnseen', 'valuesSeen', 'valuesUnseen', 'noScoredValues'].map((k) => `${r[k].pct ?? '-'}% (${r[k].k}/${r[k].n})`).join(' | ')} |`), '')
}
writeFileSync(`${DIR}/COMPARE.md`, lines.join('\n') + '\n')
writeFileSync(`${DIR}/compare.json`, JSON.stringify({ locale: LOCALE, table, pairs, split: splitRows }, null, 2))
console.log(lines.join('\n'))
