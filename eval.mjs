// Runs BotPsy (optionally with a LoRA adapter) on a set of cases and scores the tool
// calls three ways (lib/score.mjs): semantic (headline), strict (secondary), lenient.
//
// Usage:
//   node eval.mjs --locale sw-KE|am-ET|es-ES|en-US [--split heldout|dev] [--prompt default|context]
//                 [--adapter adapters/x.gguf] [--think 0|512] [--label name] [--out results/v2/sw-KE]
//                 [--limit N | --spread N] [--force]
//                 [--requests-file data/translated/<locale>-<translator>.jsonl]
//
// Sets: --split heldout reads data/heldout/<locale>.jsonl (the shared held-out, 336 MASSIVE
// test ids); --split dev reads data/<locale>/dev.jsonl (MASSIVE dev split, epoch choice).
// A full held-out run refuses to overwrite an existing result (each configuration
// touches the held-out once); --force overrides, --limit/--spread runs are smoke tests.
//
// Settings, identical for base and adapter runs: greedy decoding (temp 0, seed 7), no KV
// cache reuse between cases, parallel tool calls allowed. Thinking off: reasoningBudget 0,
// up to 384 new tokens. Thinking on (--think 512): reasoning budget 512, up to 2048 tokens.
// Writes <out>/<label>.json and <out>/<label>.md.
//
// Translate-first pipeline (--requests-file, held-out only): the same held-out cases, but the
// request sent to BotPsy is the cached English translation of each case (scripts/translate.mjs).
// The answer is in English, so it is scored three ways, from one run:
//   <label>.json          against the gold of the en-US twin (same MASSIVE id): headline
//   <label>-srcgold.json  against the source locale's gold (values in the source language)
//   <label>-either.json   correct if correct under either gold (localised names and places)
// Extra arguments are checked against the text BotPsy saw (en gold) or the source request plus
// its translation (source gold). Each case also carries the translation latency (translateMs).
//
// Compact prompt (--prompt compact, night run): the tools are written in the prompt text, so
// completion() gets no tools and the answer is parsed with the SDK's own qwen35 parser
// (lib/toolparse.mjs). Everything else (greedy, no KV cache, budgets) is unchanged.
//
// --gold-both (held-out or dev, locale other than en-US): the answers are also scored against the gold
// of the en-US twin, so a model answering in the request language can be compared with the
// translate-first pipeline on the same golds. Writes two more files from the same run:
//   <label>-engold.json   against the en-US twin's gold (request = the source request)
//   <label>-either.json   correct under the source gold or the en-US twin's gold
import { loadModel, completion, unloadModel } from '@qvac/sdk'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { TOOLS, RECIPE_DIR, systemPrompt, toolsInText } from './lib/format.mjs'
import { scoreCase, scoreSemantic } from './lib/score.mjs'
import { summarize, markdown } from './lib/report.mjs'
import { MODEL_PATH, arg, flag, log, memorySampler } from './lib/sys.mjs'
import { readLocale, toCall } from './lib/massive.mjs'

const locale = arg('locale', 'sw-KE')
const split = arg('split', 'heldout')
const prompt = arg('prompt', 'default')
const adapter = arg('adapter', '') ? resolve(arg('adapter')) : ''
const think = Number(arg('think', '0'))
const label = arg('label', `${adapter ? 'adapter' : 'base'}-${prompt}-think${think}-${split}`)
const outDir = resolve(arg('out', `${RECIPE_DIR}/results/v2/${locale}`))
const dataFile = split === 'dev' ? `${RECIPE_DIR}/data/${locale}/dev.jsonl` : `${RECIPE_DIR}/data/heldout/${locale}.jsonl`
const reqFile = arg('requests-file', '') ? resolve(arg('requests-file')) : ''
const goldBoth = flag('gold-both')
const textTools = toolsInText(prompt)
const parser = textTools ? await import('./lib/toolparse.mjs') : null
if (goldBoth && (locale === 'en-US' || reqFile)) { console.error('--gold-both is for a locale other than en-US, without --requests-file'); process.exit(1) }
const readJsonl = (p) => readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
if (reqFile && split !== 'heldout') { console.error('--requests-file is for the held-out split only'); process.exit(1) }
if (reqFile && !existsSync(reqFile)) { console.error(`requests file not found: ${reqFile}`); process.exit(1) }
const xl = reqFile ? new Map(readJsonl(reqFile).map((r) => [r.id, r])) : null
// en-US twins: the held-out file, or for the dev split (--gold-both) the same MASSIVE ids in en-US
// (dev cases were kept only if their twin maps to the same tool and argument names)
const devTwins = () => new Map(readLocale('en-US').filter((r) => r.partition === 'dev' && toCall(r)).map((r) => [`massive-${r.id}`, { id: `massive-${r.id}`, massive_id: r.id, locale: 'en-US', lang: 'en', category: toCall(r).tool, intent: r.intent, annot_utt: r.annot_utt, request: r.utt, expected_calls: toCall(r).calls }]))
const enGold = (reqFile || goldBoth) ? (split === 'dev' ? devTwins() : new Map(readJsonl(`${RECIPE_DIR}/data/heldout/en-US.jsonl`).map((r) => [r.id, r]))) : null
const xlMetaFile = reqFile.replace(/\.jsonl$/, '.meta.json')
const xlMeta = reqFile && existsSync(xlMetaFile) ? JSON.parse(readFileSync(xlMetaFile, 'utf8')) : null
if (adapter && !existsSync(adapter)) { console.error(`adapter not found: ${adapter}`); process.exit(1) }
if (!existsSync(dataFile)) { console.error(`no data file ${dataFile} (node scripts/build-massive.mjs --locale ...)`); process.exit(1) }
systemPrompt(prompt) // throws on an unknown prompt name

const limit = Number(arg('limit', '0'))
const spread = Number(arg('spread', '0'))
const allCases = readFileSync(dataFile, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
const cases = spread ? allCases.filter((_, i) => i % Math.floor(allCases.length / spread) === 0).slice(0, spread) : limit ? allCases.slice(0, limit) : allCases
const partial = cases.length < allCases.length
const outLabels = xl ? [label, `${label}-srcgold`, `${label}-either`] : goldBoth ? [label, `${label}-engold`, `${label}-either`] : [label]
for (const l of outLabels) {
  if (split === 'heldout' && !partial && existsSync(`${outDir}/${l}.json`) && !flag('force')) {
    console.error(`${outDir}/${l}.json exists: each configuration touches the held-out once (use --force to rerun)`)
    process.exit(1)
  }
}
if (goldBoth) {
  const miss = cases.filter((c) => !enGold.has(c.id))
  if (miss.length) { console.error(`${miss.length} cases have no en-US twin: ${miss.slice(0, 5).map((c) => c.id).join(', ')}`); process.exit(1) }
}
if (xl) {
  const miss = cases.filter((c) => !xl.has(c.id) || !enGold.has(c.id) || xl.get(c.id).source !== c.request)
  if (miss.length) { console.error(`${miss.length} cases have no translation, no en-US twin or a different source text: ${miss.slice(0, 5).map((c) => c.id).join(', ')}`); process.exit(1) }
}
const PREDICT = Number(arg('predict', think === 0 ? '384' : '2048'))
const GEN = { temperature: 0, seed: 7, predict: PREDICT, reasoningBudget: think, parallelToolCalls: true }

async function ask (modelId, request) {
  const t0 = performance.now()
  const run = completion({
    modelId,
    history: [{ role: 'system', content: systemPrompt(prompt) }, { role: 'user', content: request }],
    // compact prompt: the tools are in the prompt text, none are passed natively
    ...(textTools ? {} : { tools: TOOLS, toolDialect: 'qwen35' }),
    stream: true,
    kvCache: false,
    captureThinking: true,
    generationParams: GEN
  })
  const toolErrors = []
  for await (const ev of run.events) if (ev.type === 'toolError') toolErrors.push(ev.error?.message || String(ev.error))
  const f = await run.final
  const parsed = textTools ? parser.parseAnswer(f.contentText || '', TOOLS) : null
  if (parsed) toolErrors.push(...parsed.errors)
  return {
    ms: Math.round(performance.now() - t0),
    calls: parsed ? parsed.calls : (f.toolCalls || []).map((c) => ({ name: c.name, arguments: c.arguments })),
    content: parsed ? parsed.content : f.contentText || '',
    ...(parsed ? { rawAnswer: f.contentText || '' } : {}),
    thinking: f.thinkingText || '',
    toolErrors,
    promptTokens: f.stats?.promptTokens,
    generatedTokens: f.stats?.generatedTokens,
    stopReason: f.stopReason
  }
}

const mem = memorySampler()
let modelId
const out = { label, locale, split, prompt, think, adapter: adapter ? adapter.replace(RECIPE_DIR + '/', '') : null, model: MODEL_PATH, dataFile: dataFile.replace(RECIPE_DIR + '/', ''), partial, settings: { ...GEN, ctxSize: 4096 }, systemPrompt: systemPrompt(prompt), toolsPassed: textTools ? 'none: the tools are in the prompt text, answer parsed by lib/toolparse.mjs' : 'native (tools.json, qwen35 dialect)', ...(parser ? { parser: parser.PARSER } : {}), startedAt: new Date().toISOString(), cases: [] }
if (xl) {
  out.requestsFile = reqFile.replace(RECIPE_DIR + '/', '')
  out.translation = xlMeta ? { translator: xlMeta.translator, model: xlMeta.model, medianMs: xlMeta.medianMs, p90Ms: xlMeta.p90Ms, peakRssGB: xlMeta.peakRssGB, settings: xlMeta.settings } : null
}
const outSrc = xl ? { ...out, label: `${label}-srcgold`, gold: `source (${locale})`, cases: [] } : null
const outEither = (xl || goldBoth) ? { ...out, label: `${label}-either`, gold: `en-US or source (${locale})`, cases: [] } : null
const outEn = goldBoth ? { ...out, label: `${label}-engold`, gold: 'en-US twin (request = the source request)', cases: [] } : null
if (xl) out.gold = 'en-US twin'
if (goldBoth) out.gold = `source (${locale})`

function caseRow (c, r, extra = {}) {
  const strict = scoreCase(c.expected_calls, r.calls)
  const lenient = scoreCase(c.expected_calls, r.calls, { lenient: true })
  const sem = scoreSemantic(c, r)
  return { id: c.id, massive_id: c.massive_id, lang: c.lang, category: c.category, request: c.request, ...extra, expected: c.expected_calls, ...r, correct: sem.correct, outcome: sem.outcome, viaAlternative: sem.viaAlternative || false, toolNameOk: sem.toolNameOk, saysNoLanguage: sem.saysNoLanguage || false, correctStrict: strict.correct, correctLenient: lenient.correct, toolNamesCorrect: strict.toolNamesCorrect, notes: sem.notes, notesStrict: strict.notes }
}
try {
  const tLoad = performance.now()
  modelId = await loadModel({
    modelSrc: MODEL_PATH,
    modelType: 'llamacpp-completion',
    modelConfig: { ctxSize: 4096, tools: true, reasoningBudget: think, device: 'gpu', ...(adapter ? { lora: adapter } : {}) }
  })
  out.loadMs = Math.round(performance.now() - tLoad)
  log(`${label}: model loaded in ${out.loadMs} ms${adapter ? ` with ${adapter}` : ''}, ${cases.length} cases from ${out.dataFile}, prompt ${prompt}, thinking ${think}`)
  await ask(modelId, 'Hello!') // warm-up, not scored

  for (const c of cases) {
    const t = xl ? xl.get(c.id) : null
    const r = await ask(modelId, t ? t.english : c.request)
    let row
    if (!t) {
      row = caseRow(c, r)
      out.cases.push(row)
      if (goldBoth) {
        const re = caseRow({ ...enGold.get(c.id), request: c.request }, r)
        outEn.cases.push(re)
        const any = row.correct || re.correct
        outEither.cases.push({ ...row, correct: any, outcome: any ? 'correct' : row.outcome, correctStrict: row.correctStrict || re.correctStrict, correctLenient: row.correctLenient || re.correctLenient, toolNameOk: row.toolNameOk || re.toolNameOk, viaAlternative: row.correct ? row.viaAlternative : re.viaAlternative, correctBy: row.correct && re.correct ? 'both' : row.correct ? 'source' : re.correct ? 'en' : null, expectedEn: re.expected })
      }
    } else {
      const extra = { sourceRequest: c.request, sentRequest: t.english, translateMs: t.ms }
      row = caseRow({ ...enGold.get(c.id), request: t.english }, r, extra)
      const rs = caseRow({ ...c, request: `${c.request} ${t.english}` }, r, extra)
      out.cases.push(row)
      outSrc.cases.push(rs)
      const any = row.correct || rs.correct
      outEither.cases.push({ ...row, correct: any, outcome: any ? 'correct' : row.outcome, correctStrict: row.correctStrict || rs.correctStrict, correctLenient: row.correctLenient || rs.correctLenient, toolNameOk: row.toolNameOk || rs.toolNameOk, viaAlternative: row.correct ? row.viaAlternative : rs.viaAlternative, correctBy: row.correct && rs.correct ? 'both' : row.correct ? 'en' : rs.correct ? 'source' : null, expectedSource: c.expected_calls })
    }
    log(`${c.id} ${row.correct ? 'OK  ' : 'MISS'} ${row.correctStrict ? 's' : '-'} ${row.outcome.padEnd(14)} ${r.ms} ms  ${t ? `[${t.english}] ` : ''}${r.calls.map((x) => `${x.name}(${JSON.stringify(x.arguments)})`).join(' + ') || '(no call) ' + r.content.slice(0, 60).replace(/\s+/g, ' ')}`)
  }
} catch (e) {
  out.error = String(e?.stack || e)
  log('ERROR', out.error)
} finally {
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  const m = mem.stop()
  mkdirSync(outDir, { recursive: true })
  for (const o of [out, outSrc, outEn, outEither].filter(Boolean)) {
    if (o !== out) o.error = out.error
    summarize(o, { predict: PREDICT, mem: m })
    writeFileSync(`${outDir}/${o.label}.json`, JSON.stringify(o, null, 2))
    writeFileSync(`${outDir}/${o.label}.md`, markdown(o))
    if (o !== out) { const x = o.summary; log(`${o.label}: semantic ${x.semanticPct}% (${x.semantic}/${x.toolCases}) CI ${x.semanticCI95.join('-')}, right tool ${x.rightToolPct}%`) }
  }
  const s = out.summary
  log(`${label}: semantic ${s.semanticPct}% (${s.semantic}/${s.toolCases}) CI ${s.semanticCI95.join('-')}, strict ${s.strictPct}%, right tool ${s.rightToolPct}%, clarify ${s.clarifyPct}%, no-tool ${s.noToolCorrect}/${s.noToolCases}, median ${s.medianLatencyMs} ms, peak ${s.peakRssGB} GB, wall ${s.wallS} s`)
  process.exit(out.error ? 1 : 0)
}
