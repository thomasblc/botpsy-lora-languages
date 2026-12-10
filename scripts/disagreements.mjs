// Lists every case where the semantic and the strict scores disagree, for a hand check,
// across all v2 result files of a locale (and the English twins).
// Writes results/v2/<locale>/DISAGREEMENTS.md (one row per distinct case and prediction).
//
// Usage: node scripts/disagreements.mjs [--locale sw-KE]
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'

const LOCALE = arg('locale', 'sw-KE')
const dirs = [`${RECIPE_DIR}/results/v2/${LOCALE}`, `${RECIPE_DIR}/results/v2/en-US`]
const seen = new Map()
for (const d of dirs) {
  if (!existsSync(d)) continue
  for (const f of readdirSync(d).filter((x) => x.endsWith('.json') && !/^(compare|overlap|seen|train|smoke|build)/.test(x))) {
    const r = JSON.parse(readFileSync(`${d}/${f}`, 'utf8'))
    if (!Array.isArray(r.cases)) continue
    for (const c of r.cases) {
      if (!c.expected?.length || c.correct === c.correctStrict) continue
      const key = `${c.id}|${JSON.stringify(c.calls)}`
      if (!seen.has(key)) seen.set(key, { c, runs: [] })
      seen.get(key).runs.push(`${d.split('/').at(-1)}/${f.replace('.json', '')}`)
    }
  }
}
const rows = [...seen.values()].sort((a, b) => (a.c.correct === b.c.correct ? a.c.id.localeCompare(b.c.id) : a.c.correct ? -1 : 1))
const cell = (s) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ')
const md = [`# Strict vs semantic disagreements (${LOCALE} and English twins)`, '',
  `${rows.filter((r) => r.c.correct).length} distinct predictions pass semantic but fail strict; ${rows.filter((r) => !r.c.correct).length} pass strict but fail semantic. Verdict column: hand check (ok = the semantic call is right).`, '',
  '| Case | Semantic | Request | Expected | Predicted | Runs | Verdict |', '|---|---|---|---|---|---|---|',
  ...rows.map(({ c, runs }) => `| ${c.id} | ${c.correct ? 'pass' : 'fail'}${c.viaAlternative ? ' (alternative)' : ''} | ${cell(c.request)} | ${cell(c.expected.map((x) => `${x.name} ${JSON.stringify(x.arguments)}`).join(' + '))} | ${cell(c.calls.map((x) => `${x.name} ${JSON.stringify(x.arguments)}`).join(' + '))} | ${runs.join(', ')} | |`)]
writeFileSync(`${RECIPE_DIR}/results/v2/${LOCALE}/DISAGREEMENTS.md`, md.join('\n') + '\n')
console.log(`${rows.length} distinct disagreements -> results/v2/${LOCALE}/DISAGREEMENTS.md`)
