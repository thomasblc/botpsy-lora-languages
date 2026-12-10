// Re-scores stored eval results with the current lib/score.mjs (no model): the saved
// predictions are kept, the scores, outcomes, summary and Markdown are recomputed. Every
// configuration is rescored the same way, so a scorer fix never favours one side.
// Usage: node scripts/rescore.mjs results/v2/sw-KE/*.json results/v2/en-US/*.json
import { readFileSync, writeFileSync } from 'node:fs'
import { scoreCase, scoreSemantic } from '../lib/score.mjs'
import { summarize, markdown } from '../lib/report.mjs'
import { LANG } from '../lib/massive.mjs'

for (const f of process.argv.slice(2)) {
  const out = JSON.parse(readFileSync(f, 'utf8'))
  if (!Array.isArray(out.cases) || !out.locale) continue
  const before = out.summary?.semantic
  for (const c of out.cases) {
    const cs = { massive_id: c.massive_id, lang: c.lang || LANG[out.locale], request: c.request, expected_calls: c.expected }
    const sem = scoreSemantic(cs, c)
    const strict = scoreCase(c.expected, c.calls)
    Object.assign(c, { lang: cs.lang, correct: sem.correct, outcome: sem.outcome, viaAlternative: sem.viaAlternative || false, toolNameOk: sem.toolNameOk, saysNoLanguage: sem.saysNoLanguage || false, correctStrict: strict.correct, correctLenient: scoreCase(c.expected, c.calls, { lenient: true }).correct, toolNamesCorrect: strict.toolNamesCorrect, notes: sem.notes, notesStrict: strict.notes })
  }
  out.rescoredAt = new Date().toISOString()
  summarize(out)
  writeFileSync(f, JSON.stringify(out, null, 2))
  writeFileSync(f.replace(/\.json$/, '.md'), markdown(out))
  console.log(`${f}: semantic ${before} -> ${out.summary.semantic}/${out.summary.toolCases}, strict ${out.summary.strict}`)
}
