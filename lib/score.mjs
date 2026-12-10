// Scoring of one held-out case: did the model call the right tool with the right
// arguments?
//
// Expected arguments are MASSIVE slot values, verbatim, and the tool schema asks
// for values "exactly as the user said it". So:
//   strict   the predicted call has the same tool name and exactly the same set
//            of arguments, each equal after normalisation (lower case, trimmed,
//            inner spaces collapsed, wrapping quotes and end punctuation removed).
//            A missing argument or an extra one (a value the user never said) fails.
//   lenient  same tool name; each expected argument matches if one value contains
//            the other ("mkutano" vs "mkutano wa timu"); extra arguments are ignored.
// web_search is scored on the tool name only: its query is the whole request.
// No-tool cases are correct when the model calls nothing.
export const UNSCORED = { web_search: ['query'] }

export function normText (v) {
  if (v === undefined || v === null) return ''
  return String(v).normalize('NFKC').toLowerCase().trim()
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .replace(/[.,!?;:]+$/g, '').replace(/\s+/g, ' ').trim()
}

const scoredArgs = (name, args) => Object.fromEntries(Object.entries(args || {})
  .filter(([k, v]) => !(UNSCORED[name] || []).includes(k) && normText(v) !== '')
  .map(([k, v]) => [k, normText(v)]))

function callMisses (e, p, lenient) {
  const ea = scoredArgs(e.name, e.arguments); const pa = scoredArgs(p.name, p.arguments)
  const misses = []
  for (const [k, v] of Object.entries(ea)) {
    if (!(k in pa)) { misses.push(`${k}: missing (expected "${v}")`); continue }
    const ok = pa[k] === v || (lenient && v.length > 2 && pa[k].length > 2 && (pa[k].includes(v) || v.includes(pa[k])))
    if (!ok) misses.push(`${k}: expected "${v}", got "${pa[k]}"`)
  }
  if (!lenient) for (const k of Object.keys(pa)) if (!(k in ea)) misses.push(`${k}: not said by the user, got "${pa[k]}"`)
  return misses
}

// One-to-one matching of predicted calls to expected calls, any order.
export function scoreCase (expectedCalls, predictedCalls, { lenient = false } = {}) {
  const pred = predictedCalls.map((c) => ({ name: c.name, arguments: c.arguments || {} }))
  const toolNamesCorrect = expectedCalls.map((c) => c.name).sort().join(',') === pred.map((c) => c.name).sort().join(',')
  if (expectedCalls.length === 0) {
    return { correct: pred.length === 0, toolNamesCorrect, notes: pred.length ? [`expected no tool call, got ${pred.map((c) => c.name).join(', ')}`] : [] }
  }
  const used = new Set(); const notes = []
  let matched = 0
  for (const e of expectedCalls) {
    let found = -1; let firstMiss = null
    pred.forEach((p, i) => {
      if (found >= 0 || used.has(i) || p.name !== e.name) return
      const m = callMisses(e, p, lenient)
      if (m.length === 0) found = i
      else if (!firstMiss) firstMiss = m
    })
    if (found >= 0) { used.add(found); matched++ } else notes.push(firstMiss ? `${e.name}: ${firstMiss.join('; ')}` : `${e.name}: not called`)
  }
  const unmatched = pred.filter((_, i) => !used.has(i))
  if (unmatched.length) notes.push(`unmatched predicted call(s): ${unmatched.map((c) => c.name).join(', ')}`)
  return { correct: matched === expectedCalls.length && unmatched.length === 0, toolNamesCorrect, notes }
}

// ---------- semantic scorer (v2 headline) ----------
// Same tool (or an adjudicated alternative, data/adjudication.json), and every
// expected argument present with the same meaning: times compared as clock times or
// durations (Swahili and Ethiopian clocks included), dates and other values compared
// on canonical tokens (lib/canon.mjs: number words, days, months, today/tomorrow,
// relations, articles and possessives, accents and punctuation), with word-boundary
// containment ("pacific standard time" holds "pacific"). An extra argument passes
// only if its value was said in the request (or it is an email body or subject):
// an invented value fails. One call expected, one call made.
import { canonTokens, canonTime, timesMatch, emailCanon } from './canon.mjs'
import { readFileSync, existsSync } from 'node:fs'

const ADJ_FILE = new URL('../data/adjudication.json', import.meta.url).pathname
export const ADJUDICATION = existsSync(ADJ_FILE) ? JSON.parse(readFileSync(ADJ_FILE, 'utf8')).cases : {}
// arguments a model may add to send_email without being wrong (adjudication rule)
export const FREE_EXTRA_ARGS = { send_email: ['body', 'subject', 'message', 'content', 'text'] }

const contains = (A, B) => B.length > 0 && A.length >= B.length && A.some((_, i) => B.every((b, j) => A[i + j] === b))
const join = (A) => A.join('')
function predTokenSets (v, lang, argName) {
  const sets = [canonTokens(v, lang, argName)]
  if (lang !== 'en') sets.push(canonTokens(v, 'en', argName))
  return sets
}
export function textMatch (gold, pred, lang, argName = '') {
  const A = canonTokens(gold, lang, argName)
  for (const B of predTokenSets(pred, lang, argName)) {
    if (join(A) === join(B)) return true
    // the prediction keeps a little more of the request ("my boss", "mkutano wa timu"), but a
    // value padded with the rest of the request ("niambie wakati wa sasa huko los angels") fails
    if (contains(B, A) && B.length - A.length <= Math.max(1, Math.floor(A.length / 2))) return true
    if (contains(A, B) && B.length * 2 > A.length && join(B).length >= 3) return true // keeps most of it
    if (lang === 'en' && A.length === B.length && A.slice(0, -1).join(' ') === B.slice(0, -1).join(' ') && A.at(-1) === B.at(-1) + 's') return true
  }
  return false
}

const ISO = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/
const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const dateTokens = (v, lang) => {
  const s = String(v ?? '').replace(ISO, (_, y, m, d) => `${MONTH_NAMES[Number(m) - 1] || m} ${Number(d)} ${y}`)
  return canonTokens(s, lang, 'date').filter((w) => w !== 'year')
}
const WEEKDAYS = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'])
const sorted = (A) => [...A].sort().join(' ')
export function dateMatch (gold, pred, lang) {
  const A = dateTokens(gold, lang)
  const preds = [dateTokens(pred, lang)]; if (lang !== 'en') preds.push(dateTokens(pred, 'en'))
  for (let B of preds) {
    // a year the user did not say is dropped
    if (!A.some((w) => /^\d{4}$/.test(w))) B = B.filter((w) => !/^\d{4}$/.test(w))
    if (sorted(A) === sorted(B)) return true
    // "next" before a weekday is the same day in practice ("next tuesday" vs "tuesday")
    const noNext = (X) => X.filter((w) => w !== 'next')
    if (sorted(noNext(A)) === sorted(noNext(B)) && noNext(A).length === 1 && WEEKDAYS.has(noNext(A)[0])) return true
  }
  return textMatch(gold, pred, lang, 'date') && A.length > 0 && !A.some((w) => /^\d+$/.test(w) || WEEKDAYS.has(w) || ['today', 'tomorrow', 'next'].includes(w))
}

export function argMatch (argName, gold, pred, lang) {
  if (normText(gold) === normText(pred)) return true
  if (argName === 'time') {
    if (timesMatch(gold, pred, lang) || (lang !== 'en' && timesMatch(gold, pred, lang, 'en'))) return true
    // when the gold is a clock time or a duration, words that are not one do not match
    if (canonTime(gold, lang)) return false
    return textMatch(gold, pred, lang, argName)
  }
  if (argName === 'date') return dateMatch(gold, pred, lang)
  return textMatch(gold, pred, lang, argName)
}

// Was an extra argument value said by the user? All its canonical tokens appear in
// the canonical request.
export function grounded (value, request, lang) {
  const R = new Set([...canonTokens(request, lang), ...(lang !== 'en' ? canonTokens(request, 'en') : [])])
  if (emailCanon(value, lang)) return true
  return predTokenSets(value, lang, '').some((B) => B.length > 0 && B.every((w) => R.has(w)))
}

// An extra argument passes only when it is a date or a time the user said ("kesho" added
// to an alarm): request words dropped into another slot ("tafadhali" as the artist) fail.
const DATE_WORDS = new Set(['today', 'tomorrow', 'yesterday', 'week', 'weekend', 'month', 'next', ...WEEKDAYS, ...MONTH_NAMES])
export function extraOk (k, v, request, lang) {
  if (k === 'time') return canonTime(v, lang) !== null && grounded(v, request, lang)
  if (k === 'date') { const t = dateTokens(v, lang); return t.length > 0 && t.every((w) => DATE_WORDS.has(w) || /^\d+$/.test(w)) && grounded(v, request, lang) }
  return false
}

const QUESTION = /[?？፧]/
const NO_LANGUAGE = /language|translat|understand (what|your|the)|don'?t understand|not sure what you|unclear|appears to be (in )?(swahili|amharic|spanish)/i

// Scores one case three ways and classifies the outcome.
// c: held-out case { massive_id, lang, request, expected_calls }; r: { calls, content }
export function scoreSemantic (c, r, { adjudication = ADJUDICATION } = {}) {
  const expected = c.expected_calls; const pred = (r.calls || []).map((x) => ({ name: x.name, arguments: x.arguments || {} }))
  const lang = c.lang
  if (expected.length === 0) {
    return { correct: pred.length === 0, toolNameOk: pred.length === 0, outcome: pred.length ? 'call_when_none' : 'correct', notes: pred.length ? [`called ${pred.map((x) => x.name).join(', ')}`] : [] }
  }
  const gold = expected[0]
  const adj = adjudication[String(c.massive_id)]
  const options = [{ name: gold.name, args: Object.fromEntries(Object.keys(gold.arguments).map((k) => [k, k])), nameOnly: gold.name === 'web_search', isGold: true },
    ...((adj && adj.acceptable_calls) || []).map((a) => ({ ...a, args: a.args || {} }))]
  const okNames = new Set(options.map((o) => o.name))
  const toolNameOk = pred.length === 1 && okNames.has(pred[0].name)
  const notes = []
  let correct = false; let viaAlternative = false
  if (pred.length === 1) {
    const p = pred[0]
    for (const o of options.filter((x) => x.name === p.name)) {
      const miss = []
      if (!o.nameOnly) {
        for (const [pa, ga] of Object.entries(o.args)) {
          const gv = gold.arguments[ga]
          if (gv === undefined || gv === '') continue
          const pv = p.arguments[pa]
          if (pv === undefined || normText(pv) === '') { miss.push(`${pa}: missing (expected "${gv}")`); continue }
          if (!argMatch(pa === ga ? pa : ga, gv, pv, lang)) miss.push(`${pa}: expected "${gv}", got "${pv}"`)
        }
        const mapped = new Set(Object.keys(o.args))
        for (const [k, v] of Object.entries(p.arguments)) {
          if (mapped.has(k) || normText(v) === '' || (FREE_EXTRA_ARGS[p.name] || []).includes(k)) continue
          if (!extraOk(k, v, c.request, lang)) miss.push(`${k}: "${v}" is not a value the user gave`)
        }
      }
      if (miss.length === 0) { correct = true; viaAlternative = !o.isGold; break }
      if (notes.length === 0) notes.push(...miss)
    }
  } else if (pred.length > 1) notes.push(`${pred.length} calls for one request: ${pred.map((x) => x.name).join(', ')}`)
  let outcome
  if (correct) outcome = 'correct'
  else if (pred.length === 0) outcome = QUESTION.test(r.content || '') ? 'clarify' : 'no_call'
  else if (pred.some((x) => okNames.has(x.name))) outcome = 'wrong_args'
  else outcome = 'wrong_tool'
  if (pred.length === 0) notes.push(`no call: ${String(r.content || '').slice(0, 100).replace(/\s+/g, ' ')}`)
  else if (!pred.some((x) => okNames.has(x.name))) notes.push(`wrong tool: ${pred.map((x) => x.name).join(', ')}`)
  return { correct, viaAlternative, toolNameOk, outcome, saysNoLanguage: pred.length === 0 && NO_LANGUAGE.test(r.content || ''), notes }
}

// 95% Wilson score interval, in percent
export function wilson (k, n, z = 1.96) {
  if (!n) return [0, 0]
  const p = k / n; const d = 1 + z * z / n; const c = (p + z * z / (2 * n)) / d
  const h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
  return [Math.round(1000 * (c - h)) / 10, Math.round(1000 * (c + h)) / 10]
}

// Exact two-sided McNemar test on paired outcomes: b = cases only A gets right,
// c = cases only B gets right. Binomial(b + c, 0.5), two-sided.
export function mcnemar (b, c) {
  const n = b + c
  if (n === 0) return 1
  const k = Math.min(b, c)
  let lp = 0; let tail = 0
  const logC = (n, k) => { let s = 0; for (let i = 1; i <= k; i++) s += Math.log(n - k + i) - Math.log(i); return s }
  for (let i = 0; i <= k; i++) { lp = logC(n, i) - n * Math.LN2; tail += Math.exp(lp) }
  return Math.min(1, 2 * tail)
}

export function median (xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
export function percentile (xs, p) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]
}
