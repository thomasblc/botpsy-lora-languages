// Hand-check aid for the translate-first pipeline: 20 held-out requests per language (every
// 16th case, the same ids for every language) with their translations and the en-US twin, and
// how often the source-language argument values survive translation.
//
// Survival (Latin-script locales only, sw-KE and es-ES): for each tool case whose gold has a name
// or place argument (to, sender, place, destination, artist, song, station), does the source
// value appear word for word (lower case, punctuation and accents removed) in the English text?
// Amharic values are in Ethiopic script and cannot appear in an English translation, so they are
// not counted.
// Writes results/v2/translate/SAMPLES.md and results/v2/translate/survival.json.
// Usage: node scripts/translate-sample.mjs
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'

const rd = (p) => readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const OUT = `${RECIPE_DIR}/results/v2/translate`
mkdirSync(OUT, { recursive: true })
const en = new Map(rd(`${RECIPE_DIR}/data/heldout/en-US.jsonl`).map((r) => [r.id, r]))
const SETS = [['sw-KE', ['afrislm-0.8b-q8', 'afrislm-2b-q8']], ['am-ET', ['afrislm-0.8b-q8', 'afrislm-2b-q8']], ['es-ES', ['bergamot']]]
const NAMED = ['to', 'sender', 'place', 'destination', 'artist', 'song', 'station']
const norm = (s) => ' ' + String(s).toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '
const lines = ['# Translate first: hand-check sample', '', 'Every 16th held-out case (20 per language, the same MASSIVE ids in every language). Columns: source request, English translation(s), the en-US twin of the same id (a separate human translation of the same request, often with localised names).', '']
const survival = {}
for (const [loc, ts] of SETS) {
  const held = rd(`${RECIPE_DIR}/data/heldout/${loc}.jsonl`)
  const step = Math.floor(held.length / 20)
  const pick = held.filter((_, i) => i % step === 0).slice(0, 20)
  const tr = Object.fromEntries(ts.filter((t) => existsSync(`${RECIPE_DIR}/data/translated/${loc}-${t}.jsonl`)).map((t) => [t, new Map(rd(`${RECIPE_DIR}/data/translated/${loc}-${t}.jsonl`).map((r) => [r.id, r]))]))
  lines.push(`## ${loc}`, '', `| Id | Source | ${Object.keys(tr).join(' | ')} | en-US twin |`, `|---|---|${Object.keys(tr).map(() => '---|').join('')}---|`)
  for (const c of pick) lines.push(`| ${c.id} | ${c.request} | ${Object.values(tr).map((m) => m.get(c.id).english.replace(/\|/g, '/')).join(' | ')} | ${en.get(c.id).request} |`)
  lines.push('')
  if (loc === 'am-ET') continue
  for (const [t, m] of Object.entries(tr)) {
    let n = 0; let kept = 0; const lost = []
    for (const c of held) {
      for (const [k, v] of Object.entries(c.expected_calls[0]?.arguments || {})) {
        if (!NAMED.includes(k)) continue
        n++
        if (norm(m.get(c.id).english).includes(norm(v))) kept++
        else lost.push({ id: c.id, arg: k, value: v, english: m.get(c.id).english })
      }
    }
    survival[`${loc} ${t}`] = { values: n, keptVerbatim: kept, pct: Math.round(1000 * kept / n) / 10, lostExamples: lost.slice(0, 25) }
  }
}
lines.push('## Name and place values kept word for word', '', '| Locale, translator | Values | Kept | Share |', '|---|---|---|---|',
  ...Object.entries(survival).map(([k, s]) => `| ${k} | ${s.values} | ${s.keptVerbatim} | ${s.pct}% |`), '')
writeFileSync(`${OUT}/SAMPLES.md`, lines.join('\n') + '\n')
writeFileSync(`${OUT}/survival.json`, JSON.stringify(survival, null, 2))
console.log(lines.slice(-6).join('\n'))
