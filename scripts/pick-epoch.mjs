// Picks the training epoch on the dev split (never the held-out): highest semantic
// accuracy on dev tool cases, ties go to the earlier epoch. Prints the adapter path.
// Usage: node scripts/pick-epoch.mjs --locale sw-KE --train results/v2/sw-KE/train-<stamp>.json
//        [--dir results/v2/night]   (where the dev-ep<N>.json results are; default results/v2/<locale>)
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { RECIPE_DIR } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'

const LOCALE = arg('locale', 'sw-KE')
const train = JSON.parse(readFileSync(resolve(arg('train')), 'utf8'))
const DIR = arg('dir', '') ? resolve(arg('dir')) : `${RECIPE_DIR}/results/v2/${LOCALE}`
const rows = []
for (const [ep, adapter] of Object.entries(train.epochAdapters || {})) {
  const f = `${DIR}/dev-ep${ep}.json`
  if (!existsSync(f)) continue
  const s = JSON.parse(readFileSync(f, 'utf8')).summary
  rows.push({ epoch: Number(ep), adapter, semantic: s.semantic, toolCases: s.toolCases, strict: s.strict, noTool: `${s.noToolCorrect}/${s.noToolCases}` })
}
if (!rows.length) { console.error('no dev results'); process.exit(1) }
rows.sort((a, b) => b.semantic - a.semantic || a.epoch - b.epoch)
const pick = rows[0]
writeFileSync(`${DIR}/epoch-choice.json`, JSON.stringify({ rule: 'highest semantic accuracy on dev tool cases, ties to the earlier epoch', dev: rows.sort((a, b) => a.epoch - b.epoch), chosen: pick }, null, 2))
for (const r of rows) console.error(`epoch ${r.epoch}: dev semantic ${r.semantic}/${r.toolCases}, strict ${r.strict}, no-tool ${r.noTool}`)
console.error(`chosen: epoch ${pick.epoch}`)
console.log(pick.adapter)
