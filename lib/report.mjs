// Summary and Markdown report of one eval run (used by eval.mjs and scripts/rescore.mjs).
import { median, percentile, wilson } from './score.mjs'

const pct = (k, n) => (n ? Math.round((1000 * k) / n) / 10 : 0)
const k = (xs, f) => xs.filter(f).length

// Fills out.summary and out.byCategory from out.cases. mem: { peakRssGB, peakSwapAddedGB } or null
// (kept from the original run when rescoring).
export function summarize (out, { predict, mem = null } = {}) {
  const tool = out.cases.filter((c) => c.expected.length > 0)
  const none = out.cases.filter((c) => c.expected.length === 0)
  const lat = out.cases.map((c) => c.ms)
  const sem = k(tool, (c) => c.correct)
  const strict = k(tool, (c) => c.correctStrict)
  const prev = out.summary || {}
  const cap = predict ?? out.settings?.predict
  out.summary = {
    cases: out.cases.length,
    toolCases: tool.length,
    semantic: sem,
    semanticPct: pct(sem, tool.length),
    semanticCI95: wilson(sem, tool.length),
    strict,
    strictPct: pct(strict, tool.length),
    strictCI95: wilson(strict, tool.length),
    lenient: k(tool, (c) => c.correctLenient),
    rightTool: k(tool, (c) => c.toolNameOk),
    rightToolPct: pct(k(tool, (c) => c.toolNameOk), tool.length),
    viaAlternative: k(tool, (c) => c.correct && c.viaAlternative),
    outcomes: Object.fromEntries(['correct', 'wrong_args', 'wrong_tool', 'clarify', 'no_call'].map((o) => [o, k(tool, (c) => c.outcome === o)])),
    clarifyPct: pct(k(tool, (c) => c.outcome === 'clarify'), tool.length),
    saysNoLanguage: k(tool, (c) => c.saysNoLanguage),
    noToolCases: none.length,
    noToolCorrect: k(none, (c) => c.correct),
    medianLatencyMs: median(lat),
    p90LatencyMs: percentile(lat, 90),
    medianGeneratedTokens: median(out.cases.map((c) => c.generatedTokens || 0)),
    hitTokenCap: k(out.cases, (c) => c.generatedTokens >= cap),
    toolErrors: k(out.cases, (c) => (c.toolErrors || []).length > 0),
    peakRssGB: mem ? Number(mem.peakRssGB.toFixed(2)) : prev.peakRssGB,
    peakSwapAddedGB: mem ? Number(mem.peakSwapAddedGB.toFixed(2)) : prev.peakSwapAddedGB,
    wallS: mem ? Math.round((Date.now() - Date.parse(out.startedAt)) / 1000) : prev.wallS
  }
  // translate-first runs: translation latency (cached by scripts/translate.mjs) and end to end
  const xl = out.cases.filter((c) => typeof c.translateMs === 'number')
  if (xl.length) {
    const e2e = xl.map((c) => c.translateMs + c.ms)
    Object.assign(out.summary, { medianTranslateMs: median(xl.map((c) => c.translateMs)), medianEndToEndMs: median(e2e), p90EndToEndMs: percentile(e2e, 90) })
  }
  const cats = [...new Set(out.cases.map((c) => c.category))]
  out.byCategory = Object.fromEntries(cats.map((cat) => { const cs = out.cases.filter((c) => c.category === cat); return [cat, `${k(cs, (c) => c.correct)}/${cs.length}`] }))
  if (mem) out.finishedAt = new Date().toISOString()
  return out.summary
}

export function markdown (out) {
  const s = out.summary
  return [
    `# ${out.label}`, '',
    `Model: BotPsy-0.8B Q8_0${out.adapter ? ` + LoRA \`${out.adapter.split('/').pop()}\`` : ''}. Cases: ${out.dataFile} (${s.cases}${out.partial ? ', partial run' : ''}). Prompt: ${out.prompt}. Thinking budget ${out.think}, greedy decoding.${out.rescoredAt ? ` Rescored ${out.rescoredAt.slice(0, 10)} with the current scorer.` : ''}`, '',
    '| Metric (tool cases) | Value |', '|---|---|',
    `| Semantic accuracy (headline) | ${s.semanticPct}% (${s.semantic}/${s.toolCases}), 95% CI ${s.semanticCI95[0]} to ${s.semanticCI95[1]} |`,
    `| Strict accuracy (MASSIVE span, word for word) | ${s.strictPct}% (${s.strict}/${s.toolCases}) |`,
    `| Right tool | ${s.rightToolPct}% |`,
    `| Asked a clarifying question | ${s.clarifyPct}% (${s.outcomes.clarify}), of which ${s.saysNoLanguage} say they do not understand the language |`,
    `| Outcomes | ${Object.entries(s.outcomes).map(([o, v]) => `${o} ${v}`).join(', ')} |`,
    `| No-tool (joke) requests | ${s.noToolCorrect}/${s.noToolCases} |`,
    `| Median / p90 latency | ${s.medianLatencyMs} / ${s.p90LatencyMs} ms |`,
    ...(s.medianEndToEndMs != null ? [`| Translation first: median translation / median end to end / p90 end to end | ${s.medianTranslateMs} / ${s.medianEndToEndMs} / ${s.p90EndToEndMs} ms |`, `| Gold | ${out.gold} |`] : []),
    `| Peak memory (process tree) | ${s.peakRssGB} GB |`, '',
    '| Category | Semantic |', '|---|---|',
    ...Object.entries(out.byCategory).map(([cat, v]) => `| ${cat} | ${v} |`), '',
    '| Case | Semantic | Strict | Outcome | ms | Predicted | Notes |', '|---|---|---|---|---|---|---|',
    ...out.cases.map((c) => `| ${c.id} | ${c.correct ? 'yes' : 'no'} | ${c.correctStrict ? 'yes' : 'no'} | ${c.outcome} | ${c.ms} | ${(c.calls.map((x) => `${x.name} ${JSON.stringify(x.arguments)}`).join(' + ') || '(no call)').replace(/\|/g, '/')} | ${c.notes.join('; ').replace(/\|/g, '/').replace(/\n/g, ' ')} |`)
  ].join('\n') + '\n'
}
