// Night run (2026-12-09): one adapter trained on far more of one language, no translator at
// inference. Swahili (sw-KE, default) builds data/night/; Amharic (--locale am-ET or LOCALE=am-ET)
// builds data/night-am-ET/ (paths: lib/night.mjs). Below, sw stands for the locale's language and
// sources are named <lang>-real, <lang>-synthetic, <lang>-no-tool. Four sources, all from MASSIVE
// TRAIN splits only:
//
//   sw-real       every sw-KE train row that survives the v2 filters (three judges, maps to one
//                 tool call, duplicates removed); the v2 adapter used 28 per tool
//   sw-synthetic  en-US train rows translated into Swahili offline with TranslatePsy-AfriSLM-0.8B
//                 (scripts/translate-train.mjs). Gold arguments must be words of the translated
//                 sentence: each slot value is translated on its own, and the row is kept only if,
//                 for every argument, the translated value (or, for names, the original value) is
//                 found word for word in the translated sentence; the argument is that span of the
//                 sentence. Names (person, artist, song, station, email) must stay as written;
//                 places and time zones may be kept or translated. Rows that fail are dropped, with
//                 the reason recorded in data/night/synthetic-candidates.jsonl.
//   en-real       en-US train rows (English requests), EN_SHARE of the training mix: they carry
//                 MASSIVE's request-to-tool conventions that made the English control adapter strong
//   sw-no-tool    a few sw-KE general_joke train requests with a short plain-text reply and no
//                 call: a traditional Swahili riddle (kitendawili), no facts involved
//
// Amharic differences (am-ET): values are found with lib/align-am.mjs (prefixes and endings glued
// to the word, Ethiopic homophone letters folded, the gold is the whole words of the sentence);
// every value type may be the translated or the original form (names come out transliterated in
// Ge'ez script, never in their Latin spelling); length ratio bounds AM_RATIO (a Ge'ez character
// is a syllable); "untranslated" also when more than half of the letters are Latin; held-out and
// duplicate checks compare requests after the Ethiopic homophone fold; no-tool replies are the
// riddles of lib/night.mjs machine-translated into Amharic (scripts/translate-train.mjs).
//
// Never in training: any held-out id or dev id (sw-KE and en-US dev), any request equal after
// normalisation to a held-out request (Swahili or English) or a dev request; checked again by
// scripts/check-overlap-night.mjs.
//
// Files: data/<dir>/train.jsonl (every selected row with its metadata), train_fit.jsonl (what the
// LoRA trains on, shuffled), val.jsonl (validation loss only: 10% of the real rows of the language,
// stratified by tool), synthetic-candidates.jsonl; results/v2/<dir>/build-stats.json and
// results/v2/<dir>/handcheck-sample.md (Amharic: also handcheck-sample.json, the rows that
// scripts/backtranslate-night.mjs translates back to English). Rows carry "source" so results can
// say what was synthetic. Training rows use the compact prompt (lib/format.mjs).
//
// Usage: node scripts/build-night.mjs [--locale sw-KE|am-ET] [--sw-target 260 | --target 260]
//          [--en-share 0.2] [--no-tool 40] [--val-share 0.1] [--synth-max 0]
//          [--data-dir <dir>] [--out-dir <dir>]   (synth-max 0 = no cap besides the target;
//          --data-dir/--out-dir write elsewhere, to compare a rebuild with the files on disk)
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'
import { trainingRow, RECIPE_DIR } from '../lib/format.mjs'
import { arg } from '../lib/sys.mjs'
import { readLocale, judgedOk, toCall, normUtt, slotsOf, MAPPING } from '../lib/massive.mjs'
import { ethiopicFold } from '../lib/canon.mjs'
import { nightLocale } from '../lib/night.mjs'
import { findSpanAm, widenTimeAm } from '../lib/align-am.mjs'
import { nameSimilarity } from '../lib/romanize-am.mjs'

const NL = nightLocale()
const LOC = NL.locale; const L = NL.lang; const SRC_ = NL.src
const AM = L === 'am'
const SW_TARGET = Number(arg('target', arg('sw-target', '260')))
const EN_SHARE = Number(arg('en-share', '0.2'))
const NO_TOOL = Number(arg('no-tool', '40'))
const VAL_SHARE = Number(arg('val-share', '0.1'))
const SYNTH_MAX = Number(arg('synth-max', '0'))
const PROMPT = 'compact'
const OPTS = { prompt: PROMPT }

const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 }
const shuffle = (a, rand) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] } return b }
const readJsonl = (p) => (existsSync(p) ? readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const writeJsonl = (p, rows) => writeFileSync(p, rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
const count = (xs, f) => xs.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m }, {})
const SRC = (loc) => `Amazon MASSIVE 1.1, ${loc}, train split, CC BY 4.0`
// request key for the held-out, dev and duplicate checks: normalised, Ethiopic homophones folded
// (no effect on Latin text, so the Swahili keys are unchanged)
const key = (s) => ethiopicFold(normUtt(s))

// ---------- what may never be trained on ----------
const held = { sw: readJsonl(`${RECIPE_DIR}/data/heldout/${LOC}.jsonl`), en: readJsonl(`${RECIPE_DIR}/data/heldout/en-US.jsonl`) }
const dev = { sw: readJsonl(`${RECIPE_DIR}/data/${LOC}/dev.jsonl`), en: readJsonl(`${RECIPE_DIR}/data/en-US/dev.jsonl`) }
const heldIds = new Set(JSON.parse(readFileSync(`${RECIPE_DIR}/data/heldout/ids.json`, 'utf8')).idList)
const forbiddenIds = new Set([...heldIds, ...dev.sw.map((r) => r.massive_id), ...dev.en.map((r) => r.massive_id)])
const forbiddenText = new Set([...held.sw, ...held.en, ...dev.sw, ...dev.en].map((r) => key(r.request)))
const stats = { builtAt: new Date().toISOString(), ...(AM ? { locale: LOC } : {}), prompt: PROMPT, params: { [`${L.toUpperCase()}_TARGET`]: SW_TARGET, EN_SHARE, NO_TOOL, VAL_SHARE, SYNTH_MAX }, forbidden: { ids: forbiddenIds.size, texts: forbiddenText.size } }

const sw = readLocale(LOC); const en = readLocale('en-US')
const enById = new Map(en.map((r) => [r.id, r]))
const seenText = new Set() // every training request, normalised, across sources

// ---------- sw-real ----------
const swReal = []; const swRealDrops = { notJudged: 0, unmapped: 0, forbidden: 0, duplicate: 0 }
for (const r of sw) {
  if (r.partition !== 'train') continue
  if (!judgedOk(r, LOC)) { swRealDrops.notJudged++; continue }
  const c = toCall(r)
  if (!c || c.tool === 'no_tool') { swRealDrops.unmapped++; continue }
  const k = key(r.utt)
  if (forbiddenIds.has(r.id) || forbiddenText.has(k)) { swRealDrops.forbidden++; continue }
  if (seenText.has(k)) { swRealDrops.duplicate++; continue }
  seenText.add(k)
  swReal.push({ id: `massive-${r.id}`, massive_id: r.id, source: SRC_.real, lang: L, intent: r.intent, tool: c.tool, annot_utt: r.annot_utt, request: r.utt, calls: c.calls, origin: SRC(LOC) })
}
const swRealIds = new Set(swReal.map((x) => x.massive_id))

// ---------- sw-no-tool ----------
// Traditional Swahili riddles (vitendawili), the usual reply to "tell me something funny" in
// Swahili; written by the experimenter, who is not a native speaker (see DATA-NOTES.md).
// Amharic: the English riddles of lib/night.mjs, machine-translated (scripts/translate-train.mjs).
const T = NL.cache
const amReplies = AM ? readJsonl(`${T}-replies.jsonl`) : null
if (AM && amReplies.length !== NL.repliesEn.length) throw new Error(`${T}-replies.jsonl: ${amReplies.length} of ${NL.repliesEn.length} no-tool replies translated (node scripts/translate-train.mjs --locale ${LOC})`)
// The translator rendered "Riddle:" three ways (ጥያቄ "question", እብድ ጥያቄ "crazy question",
// እንቆቅልሽ "riddle"); the label is set to its own እንቆቅልሽ፦ on every reply, the only edit made by
// hand (by a non-native speaker) to the machine-translated text.
const riddleLabel = (t) => t.replace(/^[^፦:]{0,20}?(ጥያቄ|እንቆቅልሽ)\s*[፦:፡-]+\s*/u, 'እንቆቅልሽ፦ ')
const RIDDLES = AM ? NL.repliesEn.map((e) => riddleLabel(amReplies.find((x) => x.en === e)[L])) : [
  'Kitendawili: nyumba yangu haina mlango. Jibu: yai.',
  'Kitendawili: kila niendapo ananifuata. Jibu: kivuli.',
  'Kitendawili: popo mbili zavuka mto. Jibu: macho.',
  'Kitendawili: kamba yangu ndefu lakini haifungi kuni. Jibu: njia.'
]
const noToolPool = []
for (const r of sw) {
  if (r.partition !== 'train' || r.intent !== 'general_joke' || !judgedOk(r, LOC)) continue
  const k = key(r.utt)
  if (forbiddenIds.has(r.id) || forbiddenText.has(k) || seenText.has(k)) continue
  seenText.add(k)
  noToolPool.push(r)
}
const REPLY_ORIGIN = AM ? '; reply: an English riddle written by the experimenter, machine-translated by TranslatePsy-AfriSLM-0.8B Q8_0' : '; reply written by the experimenter'
const noTool = shuffle(noToolPool, rng(20261209)).slice(0, NO_TOOL).map((r, i) => ({ id: `notool-${r.id}`, massive_id: r.id, source: SRC_.noTool, lang: L, intent: r.intent, tool: 'no_tool', annot_utt: r.annot_utt, request: r.utt, calls: [], reply: RIDDLES[i % RIDDLES.length], origin: SRC(LOC) + REPLY_ORIGIN }))

// ---------- sw-synthetic ----------
const sentences = readJsonl(`${T}.jsonl`)
const slotTr = new Map(readJsonl(`${T}-slots.jsonl`).map((x) => [x.en, x[L]]))
const tmeta = existsSync(`${T}.meta.json`) ? JSON.parse(readFileSync(`${T}.meta.json`, 'utf8')) : null
const NAME_TYPES = new Set(['person', 'artist_name', 'song_name', 'radio_name', 'email_address'])
const PLACE_TYPES = new Set(['place_name', 'time_zone'])
const PERIOD = /^ (asubuhi|mchana|alasiri|jioni|usiku|alfajiri)(?![\p{L}\p{N}])/u
// Amharic: a Ge'ez character is a syllable, so a sentence is shorter in characters than its
// English source (median ratio about 0.8, scripts/build-night.mjs stats.synthetic.lengthRatio)
const RATIO = AM ? [0.3, 2] : [0.5, 3]
const NAME_MIN = 0.6 // Amharic: consonant-skeleton similarity of a respelled name to the English one
const latinShare = (s) => { const letters = s.match(/\p{L}/gu) || []; return letters.length ? letters.filter((c) => /[a-z]/i.test(c)).length / letters.length : 0 }
const clean = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim().replace(/^['`]+|['`]+$/g, '').replace(/[.!?;,]+$/, '').trim()
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// finds a value in the sentence word for word (punctuation and spacing between words free);
// returns { start, end } in the sentence or null
function findSpan (sentence, value) {
  const toks = normUtt(value).split(' ').filter(Boolean)
  if (!toks.length) return null
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${toks.map(esc).join('[^\\p{L}\\p{N}]+')}(?![\\p{L}\\p{N}])`, 'u')
  const m = re.exec(sentence)
  return m ? { start: m.index, end: m.index + m[0].length } : null
}
function synthRow (x) {
  const r = enById.get(x.massive_id)
  if (!r || r.partition !== 'train') return { reason: 'not an en-US train row' }
  const c = toCall(r)
  if (!c || c.tool === 'no_tool') return { reason: 'unmapped' }
  if (forbiddenIds.has(r.id)) return { reason: 'held-out or dev id' }
  const s = clean(x[L])
  if (!s) return { reason: 'empty' }
  if (/\n/.test(x[L].trim())) return { reason: 'several lines' }
  const ns = normUtt(s); const ne = normUtt(r.utt)
  const sTok = ns.split(' '); const eTok = new Set(ne.split(' '))
  if (ns === ne || sTok.filter((t) => eTok.has(t)).length / sTok.length > 0.7) return { reason: 'untranslated' }
  if (AM && latinShare(s) > 0.5) return { reason: 'untranslated' }
  const ratio = s.length / r.utt.length
  if (ratio < RATIO[0] || ratio > RATIO[1]) return { reason: `length ratio ${ratio.toFixed(2)}` }
  if (AM ? /(?<![\p{L}\p{N}])([\p{L}\p{N}]+)( \1){3,}(?![\p{L}\p{N}])/u.test(ns) : /(\b\S+\b)( \1){3,}/u.test(ns)) return { reason: 'repetition' }
  if (forbiddenText.has(key(s))) return { reason: 'equals a held-out or dev request' }
  const m = MAPPING[r.intent]
  const args = {}; const spans = []
  if (m.query) args.query = s
  else {
    const slots = slotsOf(r.annot_utt)
    for (const argName of Object.keys(c.calls[0].arguments)) {
      const slot = slots.find((sl) => m.args[argName].includes(sl.type) && sl.value)
      const tr = slotTr.get(slot.value)
      const cands = AM ? [tr, slot.value] : NAME_TYPES.has(slot.type) ? [slot.value] : PLACE_TYPES.has(slot.type) ? [slot.value, tr] : [tr, slot.value]
      let span = null; let used = null
      for (const v of cands.filter(Boolean).map(clean)) { span = AM ? findSpanAm(s, v) : findSpan(s, v); if (span) { used = (v === clean(slot.value) ? 'original' : 'translated') + (AM ? `-${span.form}` : ''); break } }
      if (!span) return { reason: `${slot.type} not found in the sentence`, detail: { value: slot.value, translated: tr ?? null, sentence: s } }
      // Amharic names are respelled in Ge'ez: keep one only if its Ge'ez form sounds like the
      // English name (lib/romanize-am.mjs), so a name turned into a word (Prince -> ልዑል "prince")
      // drops the row, as a translated name does in Swahili
      if (AM && NAME_TYPES.has(slot.type) && used.startsWith('translated') && nameSimilarity(tr, slot.value) < NAME_MIN) return { reason: `${slot.type} translated, not respelled`, detail: { value: slot.value, translated: tr, similarity: Number(nameSimilarity(tr, slot.value).toFixed(2)), sentence: s } }
      if (AM && slot.type === 'time') span = widenTimeAm(s, span)
      if (!AM && slot.type === 'time') { // "saa" before and a period of the day after belong to a Swahili time
        if (/(^|\s)saa $/.test(s.slice(0, span.start)) && !/^saa\b/.test(s.slice(span.start))) span.start -= 4
        const after = PERIOD.exec(s.slice(span.end)); if (after) span.end += after[0].length
      }
      if (spans.some((o) => span.start < o.end && o.start < span.end)) return { reason: 'two arguments on the same words' }
      spans.push({ ...span, type: slot.type, arg: argName, used })
      args[argName] = s.slice(span.start, span.end)
    }
  }
  let annot = s
  for (const sp of [...spans].sort((a, b) => b.start - a.start)) annot = annot.slice(0, sp.start) + `[${sp.type} : ${annot.slice(sp.start, sp.end)}]` + annot.slice(sp.end)
  return { row: { id: `synth-${r.id}`, massive_id: r.id, source: SRC_.synthetic, lang: L, intent: r.intent, tool: c.tool, annot_utt: annot, request: s, calls: [{ name: c.tool, arguments: args }], en: r.utt, en_annot_utt: r.annot_utt, valueForms: spans.map((sp) => `${sp.arg}:${sp.used}`), swTwinIsRealRow: swRealIds.has(r.id), translator: `TranslatePsy-AfriSLM-0.8B Q8_0 (en->${L}, SDK translate())`, origin: SRC('en-US') + ', machine-translated' } }
}
const candidates = []; const synthPool = []
for (const x of sentences) {
  const res = synthRow(x)
  if (res.row) {
    const k = key(res.row.request)
    if (seenText.has(k)) { candidates.push({ massive_id: x.massive_id, en: x.en, [L]: x[L], kept: false, reason: 'duplicate of another training request' }); continue }
    seenText.add(k)
    synthPool.push(res.row)
    candidates.push({ massive_id: x.massive_id, en: x.en, [L]: x[L], kept: true, args: res.row.calls[0].arguments })
  } else candidates.push({ massive_id: x.massive_id, en: x.en, [L]: x[L], kept: false, reason: res.reason, ...(res.detail ? { detail: res.detail } : {}) })
}

// ---------- en-real ----------
const enPool = []
for (const r of en) {
  if (r.partition !== 'train') continue
  const c = toCall(r)
  if (!c || c.tool === 'no_tool') continue
  const k = key(r.utt)
  if (forbiddenIds.has(r.id) || forbiddenText.has(k) || seenText.has(k)) continue
  seenText.add(k)
  enPool.push({ id: `en-${r.id}`, massive_id: r.id, source: 'en-real', lang: 'en', intent: r.intent, tool: c.tool, annot_utt: r.annot_utt, request: r.utt, calls: c.calls, origin: SRC('en-US') })
}

// ---------- selection ----------
const TOOLS_ = [...new Set(swReal.map((x) => x.tool))].sort()
const randSel = rng(20261210)
const val = []; const swFit = []
for (const t of TOOLS_) {
  const xs = shuffle(swReal.filter((x) => x.tool === t), randSel)
  const nVal = Math.max(1, Math.round(xs.length * VAL_SHARE))
  val.push(...xs.slice(0, nVal)); swFit.push(...xs.slice(nVal))
}
const synth = []
const synthUsed = new Set()
for (const t of TOOLS_) {
  const have = swFit.filter((x) => x.tool === t).length
  let need = Math.max(0, SW_TARGET - have)
  if (SYNTH_MAX) need = Math.min(need, SYNTH_MAX)
  // new requests first (their Swahili twin is not a real training row), then second renderings
  const pool = shuffle(synthPool.filter((x) => x.tool === t), randSel).sort((a, b) => Number(a.swTwinIsRealRow) - Number(b.swTwinIsRealRow))
  for (const x of pool.slice(0, need)) { synth.push(x); synthUsed.add(x.massive_id) }
}
const swTotal = swFit.length + synth.length + noTool.length
const enTarget = Math.round(EN_SHARE * swTotal / (1 - EN_SHARE))
const enSel = []
{
  const per = Math.ceil(enTarget / TOOLS_.length)
  const byTool = Object.fromEntries(TOOLS_.map((t) => [t, shuffle(enPool.filter((x) => x.tool === t), randSel).sort((a, b) => Number(synthUsed.has(a.massive_id) || swRealIds.has(a.massive_id)) - Number(synthUsed.has(b.massive_id) || swRealIds.has(b.massive_id)))]))
  for (const t of TOOLS_) enSel.push(...byTool[t].splice(0, per))
  const rest = shuffle(TOOLS_.flatMap((t) => byTool[t]), randSel)
  while (enSel.length < enTarget && rest.length) enSel.push(rest.pop())
  enSel.splice(enTarget)
}
const fit = shuffle([...swFit, ...synth, ...enSel, ...noTool], rng(20261211))

// ---------- write ----------
const DIR = NL.data
const OUT = NL.out
mkdirSync(DIR, { recursive: true }); mkdirSync(OUT, { recursive: true })
const msg = (x) => ({ id: x.id, source: x.source, ...trainingRow({ request: x.request, calls: x.calls, reply: x.reply }, OPTS) })
writeJsonl(`${DIR}/train.jsonl`, [...fit.map((x) => ({ ...x, split: 'fit' })), ...val.map((x) => ({ ...x, split: 'val' }))])
writeJsonl(`${DIR}/train_fit.jsonl`, fit.map(msg))
writeJsonl(`${DIR}/val.jsonl`, shuffle(val, rng(20261212)).map(msg))
writeJsonl(`${DIR}/synthetic-candidates.jsonl`, candidates)

const kept = candidates.filter((c) => c.kept).length
const reasons = count(candidates.filter((c) => !c.kept), (c) => c.reason.replace(/ratio [\d.]+/, 'ratio'))
stats.translation = tmeta ? { translator: tmeta.translator, candidateRows: tmeta.candidateRows, sentences: tmeta.sentences, medianSentenceMs: tmeta.medianSentenceMs, wallS: tmeta.wallS } : null
stats[`${L}Real`] = { available: swReal.length, drops: swRealDrops, fit: swFit.length, val: val.length, byTool: count(swReal, (x) => x.tool) }
stats.synthetic = {
  translated: sentences.length, survived: kept, survivalPct: sentences.length ? Math.round(1000 * kept / sentences.length) / 10 : 0,
  dropReasons: reasons, survivedByTool: count(synthPool, (x) => x.tool), selected: synth.length, selectedByTool: count(synth, (x) => x.tool),
  selectedNewRequests: synth.filter((x) => !x.swTwinIsRealRow).length, selectedSecondRenderings: synth.filter((x) => x.swTwinIsRealRow).length,
  valueForms: count(synth.flatMap((x) => x.valueForms), (v) => v),
  ...(AM ? { lengthRatio: (() => { const rs = sentences.map((x) => clean(x[L]).length / x.en.length).sort((a, b) => a - b); const q = (p) => Number(rs[Math.min(rs.length - 1, Math.floor(p * rs.length))].toFixed(2)); return { p01: q(0.01), p05: q(0.05), median: q(0.5), p95: q(0.95), p99: q(0.99), bounds: RATIO } })() } : {})
}
stats.enReal = { available: enPool.length, selected: enSel.length, target: enTarget, byTool: count(enSel, (x) => x.tool) }
stats.noTool = { available: noToolPool.length, selected: noTool.length, replies: RIDDLES }
stats.fit = { rows: fit.length, bySource: count(fit, (x) => x.source), byTool: count(fit, (x) => x.tool), [`${L}ByTool`]: count(fit.filter((x) => x.lang === L), (x) => x.tool), enSharePct: Math.round(1000 * enSel.length / fit.length) / 10, syntheticSharePct: Math.round(1000 * synth.length / fit.length) / 10 }
stats.val = { rows: val.length, bySource: count(val, (x) => x.source) }
writeFileSync(`${OUT}/build-stats.json`, JSON.stringify(stats, null, 2))

// hand-check sample: 20 selected synthetic rows (seeded), 10 dropped candidates
const sample = shuffle(synth, rng(7)).slice(0, 20)
const dropped = shuffle(candidates.filter((c) => !c.kept), rng(8)).slice(0, 10)
if (AM) {
  // Amharic: the experimenter does not read it, so the sample is translated back to English by
  // scripts/backtranslate-night.mjs, which rewrites handcheck-sample.md with that column
  const sel = sample.map((x, i) => ({ n: i + 1, massive_id: x.massive_id, tool: x.tool, en_annot_utt: x.en_annot_utt, en: x.en, request: x.request, arguments: x.calls[0].arguments, valueForms: x.valueForms }))
  const drop = dropped.map((c) => ({ massive_id: c.massive_id, en: c.en, request: String(c[L]), reason: c.reason, detail: c.detail || null }))
  const replies = NL.repliesEn.map((e, i) => ({ en: e, text: RIDDLES[i] }))
  writeFileSync(`${OUT}/handcheck-sample.json`, JSON.stringify({ total: synth.length, selected: sel, dropped: drop, replies }, null, 2))
  const { handcheckMarkdown } = await import('../lib/night.mjs')
  writeFileSync(`${OUT}/handcheck-sample.md`, handcheckMarkdown(NL, { selected: sel, dropped: drop, total: synth.length, replies }))
} else {
const L = ['# Synthetic Swahili rows: hand-check sample', '', `20 selected rows (seeded sample of ${synth.length}) and 10 dropped candidates. Source: en-US MASSIVE train rows, translated by TranslatePsy-AfriSLM-0.8B Q8_0. Observations: DATA-NOTES.md.`, '',
  '| # | MASSIVE id | Tool | English (MASSIVE) | Swahili (machine) | Gold arguments |', '|---|---|---|---|---|---|',
  ...sample.map((x, i) => `| ${i + 1} | ${x.massive_id} | ${x.tool} | ${x.en_annot_utt} | ${x.request} | ${JSON.stringify(x.calls[0].arguments).replace(/\|/g, '/')} |`), '',
  '| MASSIVE id | English | Swahili (machine) | Dropped because |', '|---|---|---|---|',
  ...dropped.map((c) => `| ${c.massive_id} | ${c.en} | ${String(c.sw).replace(/\n/g, ' ').replace(/\|/g, '/')} | ${c.reason}${c.detail ? ` (value "${c.detail.value}", alone "${c.detail.translated}")` : ''} |`), '']
writeFileSync(`${OUT}/handcheck-sample.md`, L.join('\n'))
}
console.log(JSON.stringify({ [`${L}Real`]: stats[`${L}Real`], synthetic: stats.synthetic, enReal: stats.enReal, noTool: { selected: noTool.length, available: noToolPool.length }, fit: stats.fit, val: stats.val }, null, 1))
