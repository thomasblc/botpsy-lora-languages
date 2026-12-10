// Comparison for the two follow-up experiments of 2026-12-09, on the shared held-out set:
//   1. English control adapter (adapter-en-ctrl): the same LoRA recipe trained on en-US MASSIVE
//      rows only, scored in every language. Language adapter vs English control adapter, on the
//      same cases, isolates what the language adapter learned about the language from what any
//      MASSIVE adapter learns about MASSIVE's request-to-tool conventions.
//   2. Translate first: TranslatePsy-AfriSLM (sw-KE, am-ET) or Bergamot (es-ES) turns the request
//      into English, then BotPsy answers the English text. Scored against the en-US twin's gold
//      (headline), the source locale's gold, and either.
// Semantic accuracy on the 327 tool cases, 95% Wilson intervals, exact McNemar tests on the
// discordant pairs, and the paired difference with an approximate 95% interval (Wald, paired).
// Writes results/v2/EXTRA-COMPARE.md and results/v2/extra-compare.json.
//
// Usage: node scripts/compare-extra.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { wilson, mcnemar } from '../lib/score.mjs'

const V2 = `${RECIPE_DIR}/results/v2`
const load = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null)
const LOCALES = ['sw-KE', 'am-ET', 'es-ES']
const LANG = { 'sw-KE': 'Swahili', 'am-ET': 'Amharic', 'es-ES': 'Spanish', 'en-US': 'English' }
const TRANSLATORS = { 'sw-KE': ['afrislm-0.8b-q8', 'afrislm-2b-q8'], 'am-ET': ['afrislm-0.8b-q8', 'afrislm-2b-q8'], 'es-ES': ['bergamot'] }
const TNAME = { 'afrislm-0.8b-q8': 'TranslatePsy-AfriSLM-0.8B Q8_0', 'afrislm-2b-q8': 'TranslatePsy-AfriSLM-2B Q8_0', bergamot: 'Bergamot es-en' }
const fmtP = (p) => (p < 0.001 ? '< 0.001' : p.toFixed(3))
const tool = (d) => d.cases.filter((c) => c.expected.length > 0)

function stats (d) {
  if (!d) return null
  const s = d.summary
  return { n: s.toolCases, k: s.semantic, pct: s.semanticPct, ci: s.semanticCI95, strictPct: s.strictPct, rightToolPct: s.rightToolPct, clarifyPct: s.clarifyPct, joke: `${s.noToolCorrect}/${s.noToolCases}`, medianS: s.medianLatencyMs / 1000, peakRssGB: s.peakRssGB, medianTranslateMs: s.medianTranslateMs ?? null, medianEndToEndS: s.medianEndToEndMs != null ? s.medianEndToEndMs / 1000 : null, p90EndToEndS: s.p90EndToEndMs != null ? s.p90EndToEndMs / 1000 : null, translatorPeakGB: d.translation?.peakRssGB ?? null }
}
// noWeb: leave out the 39 web_search cases, which are scored on the tool name only (a model that
// sends every request it does not understand to web_search collects them)
function pair (A, B, a, b, what, { noWeb = false } = {}) {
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
  const r1 = (x) => Math.round(1000 * x) / 10
  return { a, b, what, n, both, neither, onlyA, onlyB, p: mcnemar(onlyA, onlyB), diffPts: r1(diff), diffCI95: [r1(diff - 1.96 * se), r1(diff + 1.96 * se)] }
}

const res = { ctrl: {}, translate: {}, pairs: [] }
const R = (loc, label) => load(`${V2}/${loc}/${label}.json`)

// ---------- 1. English control adapter ----------
for (const loc of LOCALES) {
  const runs = { 'base-ctx': R(loc, 'base-ctx'), 'adapter-en-ctrl': R(loc, 'adapter-en-ctrl'), 'adapter-off': R(loc, 'adapter-off') }
  res.ctrl[loc] = Object.fromEntries(Object.entries(runs).map(([k, d]) => [k, stats(d)]))
  res.pairs.push(
    pair(runs['adapter-en-ctrl'], runs['adapter-off'], 'adapter-en-ctrl', 'adapter-off', `${loc}: ${LANG[loc]} adapter vs English control adapter (the language effect)`),
    pair(runs['base-ctx'], runs['adapter-en-ctrl'], 'base-ctx', 'adapter-en-ctrl', `${loc}: English control adapter vs prompt-only control (the MASSIVE-conventions effect)`),
    pair(runs['base-ctx'], runs['adapter-off'], 'base-ctx', 'adapter-off', `${loc}: ${LANG[loc]} adapter vs prompt-only control (the whole training effect, as reported before)`),
    pair(runs['adapter-en-ctrl'], runs['adapter-off'], 'adapter-en-ctrl', 'adapter-off', `${loc}: ${LANG[loc]} adapter vs English control adapter, without the web_search cases (288 tool cases)`, { noWeb: true }),
    pair(runs['base-ctx'], runs['adapter-en-ctrl'], 'base-ctx', 'adapter-en-ctrl', `${loc}: English control adapter vs prompt-only control, without the web_search cases (288 tool cases)`, { noWeb: true })
  )
  const web = (d) => (d ? tool(d).filter((c) => c.category === 'web_search' && c.correct).length : null)
  res.ctrl[loc].webSearchRight = Object.fromEntries(Object.entries(runs).map(([k, d]) => [k, web(d)]))
}
{
  const en = { 'base-off': R('en-US', 'base-off'), 'base-ctx': R('en-US', 'base-ctx'), 'adapter-en-ctrl': R('en-US', 'adapter-en-ctrl') }
  for (const loc of LOCALES) en[`adapter-off-en (${loc} adapter)`] = R(loc, 'adapter-off-en')
  res.ctrl['en-US'] = Object.fromEntries(Object.entries(en).map(([k, d]) => [k, stats(d)]))
  res.pairs.push(pair(en['base-ctx'], en['adapter-en-ctrl'], 'base-ctx', 'adapter-en-ctrl', 'en-US: English control adapter vs prompt-only control'))
  for (const loc of LOCALES) res.pairs.push(pair(en['adapter-en-ctrl'], en[`adapter-off-en (${loc} adapter)`], 'adapter-en-ctrl', `${loc} adapter-off-en`, `en-US twins: ${LANG[loc]} adapter vs English control adapter`))
}

// ---------- 2. Translate first ----------
for (const loc of LOCALES) {
  res.translate[loc] = {}
  const lang = R(loc, 'adapter-off'); const ctx = R(loc, 'base-ctx')
  for (const t of TRANSLATORS[loc]) {
    for (const cfg of ['base-ctx', 'adapter-en-ctrl']) {
      const label = `translate-${t}-${cfg}`
      const en = R(loc, label); const src = R(loc, `${label}-srcgold`); const either = R(loc, `${label}-either`)
      if (!en) continue
      res.translate[loc][label] = { translator: TNAME[t], config: cfg, en: stats(en), src: stats(src), either: stats(either) }
      const primary = t !== 'afrislm-2b-q8'
      if (cfg === 'base-ctx') {
        res.pairs.push(pair(en, lang, label, 'adapter-off', `${loc}: ${LANG[loc]} adapter vs translate first (${TNAME[t]}, base BotPsy, en gold)`))
        if (primary) {
          res.pairs.push(pair(either, lang, `${label} (either gold)`, 'adapter-off', `${loc}: ${LANG[loc]} adapter vs translate first (${TNAME[t]}, base BotPsy, either gold)`))
          res.pairs.push(pair(ctx, en, 'base-ctx', label, `${loc}: translate first (${TNAME[t]}, base BotPsy, en gold) vs prompt-only control`))
        }
      } else {
        res.pairs.push(pair(en, lang, label, 'adapter-off', `${loc}: ${LANG[loc]} adapter vs translate first + English control adapter (${TNAME[t]}, en gold)`))
        if (primary) res.pairs.push(pair(en, lang, label, 'adapter-off', `${loc}: ${LANG[loc]} adapter vs translate first + English control adapter (${TNAME[t]}, en gold), without the web_search cases`, { noWeb: true }))
        const base = R(loc, `translate-${t}-base-ctx`)
        if (primary) res.pairs.push(pair(base, en, `translate-${t}-base-ctx`, label, `${loc}: English control adapter vs base BotPsy, both on ${TNAME[t]} translations (en gold)`))
      }
    }
  }
}
res.pairs = res.pairs.filter(Boolean)

// ---------- report ----------
const pc = (s) => (s ? `${s.pct}% (${s.k}/${s.n}), ${s.ci[0]} to ${s.ci[1]}` : 'not run')
const L = ['# Follow-up experiments: English control adapter and translate first', '',
  'Shared held-out: 327 tool cases and 9 joke requests (no tool), the same MASSIVE ids in every language. Semantic accuracy on the tool cases, 95% Wilson intervals. Paired tests: exact two-sided McNemar on the discordant pairs; the difference is B minus A in points, with an approximate 95% interval (paired Wald). Context prompt, thinking off, greedy decoding everywhere.', '',
  '## English control adapter', '',
  'Same recipe as the language adapters, trained on 325 en-US MASSIVE train rows (28 per tool before the 90/10 split), epoch chosen on en-US dev.', '',
  '| Requests in | Model | Semantic, tool cases (95% CI) | Strict | Right tool | Clarifying question | Joke requests, no tool | Median latency |', '|---|---|---|---|---|---|---|---|']
const NAME = { 'base-ctx': 'BotPsy-0.8B (prompt-only control)', 'base-off': 'BotPsy-0.8B, default prompt', 'adapter-en-ctrl': '+ English control LoRA', 'adapter-off': '+ LoRA in the request language' }
for (const loc of [...LOCALES, 'en-US']) {
  for (const [k, s] of Object.entries(res.ctrl[loc])) {
    if (!s || k === 'webSearchRight') continue
    const name = NAME[k] || `+ ${LANG[k.match(/\((\w\w-\w\w) adapter\)/)?.[1]] || k} LoRA`
    L.push(`| ${LANG[loc]} | ${name} | ${pc(s)} | ${s.strictPct}% | ${s.rightToolPct}% | ${s.clarifyPct}% | ${s.joke} | ${s.medianS.toFixed(2)} s |`)
  }
}
L.push('', 'web_search requests answered with web_search (of 39; web_search is scored on the tool name only): ' + LOCALES.map((loc) => { const w = res.ctrl[loc].webSearchRight; return `${LANG[loc]}: prompt-only control ${w['base-ctx']}, English control adapter ${w['adapter-en-ctrl']}, ${LANG[loc]} adapter ${w['adapter-off']}` }).join('; ') + '.')
L.push('', '## Translate first', '',
  'Each request is translated to English once (TranslatePsy-AfriSLM through the SDK translate(), model card prompt, greedy; Bergamot es-en, beam 1), then BotPsy answers the English text. One model in memory at a time. Gold: en = the en-US twin of the same MASSIVE id (headline, the pipeline answers in English); source = the request language\'s own MASSIVE values; either = correct under one of the two (translators of MASSIVE localised names and places, so a Kenyan name in the Swahili request has a US name in the en-US twin).', '',
  '| Requests in | Translator | BotPsy | Semantic, en gold (95% CI) | Source gold | Either gold | Right tool | Clarifying question | Joke requests, no tool | Median translation | Median end to end | Peak memory, translator / BotPsy |', '|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const loc of LOCALES) {
  for (const x of Object.values(res.translate[loc])) {
    const s = x.en
    L.push(`| ${LANG[loc]} | ${x.translator} | ${x.config === 'base-ctx' ? 'base' : '+ English control LoRA'} | ${pc(s)} | ${x.src ? `${x.src.pct}%` : '-'} | ${x.either ? `${x.either.pct}%` : '-'} | ${s.rightToolPct}% | ${s.clarifyPct}% | ${s.joke} | ${s.medianTranslateMs} ms | ${s.medianEndToEndS.toFixed(2)} s | ${s.translatorPeakGB} / ${s.peakRssGB} GB |`)
  }
  const a = res.ctrl[loc]['adapter-off']
  if (a) L.push(`| ${LANG[loc]} | none | + LoRA in the request language (source gold) | ${pc(a)} | - | - | ${a.rightToolPct}% | ${a.clarifyPct}% | ${a.joke} | - | ${a.medianS.toFixed(2)} s | - / ${a.peakRssGB} GB |`)
}
L.push('', '## Paired tests (semantic, tool cases)', '',
  '| Comparison | A | B | Only A right | Only B right | Both | Neither | B minus A, points (approx. 95% CI) | p |', '|---|---|---|---|---|---|---|---|---|',
  ...res.pairs.map((p) => `| ${p.what} | ${p.a} | ${p.b} | ${p.onlyA} | ${p.onlyB} | ${p.both} | ${p.neither} | ${p.diffPts > 0 ? '+' : ''}${p.diffPts} (${p.diffCI95[0]} to ${p.diffCI95[1]}) | ${fmtP(p.p)} |`), '')
writeFileSync(`${V2}/EXTRA-COMPARE.md`, L.join('\n') + '\n')
writeFileSync(`${V2}/extra-compare.json`, JSON.stringify(res, null, 2))
console.log(L.join('\n'))
