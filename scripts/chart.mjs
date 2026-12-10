// Hero chart of the README: semantic accuracy on the 327 held-out tool cases, Swahili and Amharic,
// for the prompt-only control, the night LoRA adapter and the translate-first pipeline, with the
// 95% Wilson intervals. Reads results/v2/night/compare.json and results/v2/night-am-ET/compare.json
// (written by scripts/compare-night.mjs) and writes docs/results.svg. No model, no network.
//
// Usage: node scripts/chart.mjs
// The PNG in docs/ is the same SVG rendered in a browser with the Geist font.
import { readFileSync, writeFileSync } from 'node:fs'
import { RECIPE_DIR } from '../lib/format.mjs'

const load = (d) => JSON.parse(readFileSync(`${RECIPE_DIR}/results/v2/${d}/compare.json`, 'utf8')).stats
const LANGS = [
  { name: 'Swahili', s: load('night') },
  { name: 'Amharic', s: load('night-am-ET') }
]
// colour follows the configuration, in this fixed order (validated categorical slots 1 to 3)
const SERIES = [
  { key: 'baseCompact', label: 'BotPsy-0.8B, prompt only', color: '#257de0' },
  { key: 'night', label: 'BotPsy-0.8B + language LoRA', color: '#00b894' },
  { key: 'pipeEither', label: 'Translate first, then BotPsy-0.8B + English LoRA', color: '#f47230' }
]

const W = 1200; const H = 675
const FONT = "Geist, 'Helvetica Neue', Helvetica, Arial, sans-serif"
const INK = '#1a1d21'; const INK2 = '#5b6470'; const GRID = '#e6e8eb'
const plot = { x: 110, y: 190, w: 1030, h: 380 }
const yMax = 80
const y = (v) => plot.y + plot.h - (v / yMax) * plot.h
const groupW = plot.w / LANGS.length
const barW = 96; const gap = 2 // 2px surface gap between adjacent bars

const el = []
const t = (x, yy, s, o = {}) => el.push(`<text x="${x}" y="${yy}" font-family="${FONT}" font-size="${o.size || 20}" font-weight="${o.weight || 400}" fill="${o.fill || INK}" text-anchor="${o.anchor || 'start'}">${s}</text>`)

t(60, 70, 'Tool calls right on requests in Swahili and Amharic', { size: 36, weight: 500 })
// legend, one row, above the plot
let lx = 60
for (const s of SERIES) {
  el.push(`<rect x="${lx}" y="112" width="18" height="18" rx="4" fill="${s.color}"/>`)
  t(lx + 28, 127, s.label, { size: 19, fill: INK2 })
  lx += 28 + s.label.length * 9.6 + 40
}
// recessive grid and y axis
for (let v = 0; v <= yMax; v += 20) {
  el.push(`<line x1="${plot.x}" x2="${plot.x + plot.w}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? '#c3c8cf' : GRID}" stroke-width="1"/>`)
  t(plot.x - 14, y(v) + 6, `${v}%`, { size: 17, fill: INK2, anchor: 'end' })
}
LANGS.forEach((L, gi) => {
  const cx = plot.x + groupW * gi + groupW / 2
  const x0 = cx - (SERIES.length * barW + (SERIES.length - 1) * gap) / 2
  SERIES.forEach((s, i) => {
    const st = L.s[s.key]
    const x = x0 + i * (barW + gap)
    const top = y(st.pct); const base = y(0); const r = 4
    // rounded data end, square at the baseline
    el.push(`<path d="M${x},${base} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${base} Z" fill="${s.color}"><title>${L.name}, ${s.label}: ${st.pct}% (${st.k}/${st.n}), 95% CI ${st.ci[0]} to ${st.ci[1]}</title></path>`)
    const wx = x + barW / 2
    el.push(`<line x1="${wx}" x2="${wx}" y1="${y(st.ci[1])}" y2="${y(st.ci[0])}" stroke="${INK}" stroke-width="2"/>`)
    for (const c of st.ci) el.push(`<line x1="${wx - 9}" x2="${wx + 9}" y1="${y(c)}" y2="${y(c)}" stroke="${INK}" stroke-width="2"/>`)
    t(wx, y(st.ci[1]) - 12, `${st.pct}%`, { size: 22, weight: 500, anchor: 'middle' })
  })
  t(cx, plot.y + plot.h + 38, L.name, { size: 22, weight: 500, anchor: 'middle' })
})
t(60, H - 26, 'Semantic accuracy on 327 held-out MASSIVE tool requests per language. Whiskers: 95% Wilson intervals. One training seed.', { size: 16, fill: INK2 })

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Semantic accuracy, Swahili and Amharic: prompt only, LoRA, translate first">
<rect width="${W}" height="${H}" fill="#ffffff"/>
${el.join('\n')}
</svg>
`
writeFileSync(`${RECIPE_DIR}/docs/results.svg`, svg)
console.log('docs/results.svg')
for (const L of LANGS) console.log(L.name, SERIES.map((s) => `${s.key} ${L.s[s.key].pct}% [${L.s[s.key].ci.join(', ')}]`).join(' | '))
