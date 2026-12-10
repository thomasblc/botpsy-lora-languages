// Amharic value alignment for the synthetic night rows (scripts/build-night.mjs --locale am-ET):
// finds a slot value, translated on its own, inside the translated sentence.
//
// Why Swahili's word-for-word rule is not enough: Amharic (Ge'ez script) glues prepositions to
// the front of a word and possessive, definite, object and plural endings to its end, and an
// ending that starts with a vowel changes the vowel of the last syllable (ቤት "house" -> ቤቱ "the
// house", ቤቶች "houses"). A value translated alone ("moscow" -> ሞስኮ) appears in the sentence
// with its preposition (በሞስኮ "in Moscow"); "twelve" -> ለአስራ ሁለት "for twelve". The rule:
//
//   - words are compared after NFKC, lower case and the Ethiopic homophone fold of the scorer
//     (lib/canon.mjs ethiopicFold: ሐ ኀ -> ሀ, ሠ -> ሰ, ዐ -> አ, ፀ -> ጸ), so አሥራ matches አስራ
//   - the value's words must appear in order, as whole words, punctuation between them free
//   - the FIRST word may carry up to two glued prefixes from PREFIXES (በ at, ለ for, የ of, ከ from,
//     ስለ about, እንደ like, ወደ to, እስከ until, ከነ with; not the colloquial እ "at", which would
//     turn ንግድ "business" into a match for እንግዳ "guest")
//   - the LAST word may end in up to three suffix syllables from SUFFIX_CHARS (ን object, ው ዋ ቱ
//     definite, ዎች ኦች plural, ዬ ህ ሽ ቸው ችን possessive, ም ና ስ also/and/topic, ኛ ordinal), and
//     its last syllable may change vowel only when it is a sixth-order (vowelless) consonant,
//     the case where an ending fuses with it, and only to the vowels those endings bring (u, a,
//     e, o, wa: ቤቱ, ልጃችን, ልጄ, ቤቶች, ልጇ); only for words of at least two syllables, so a
//     one-syllable value cannot match the start of an unrelated word
//   - middle words must match exactly
//   - the demonstrative ይህ "this" takes the form ዚህ after a prefix (የዚህ ሳምንት "of this week"):
//     a value word ይህ also matches ዚህ (with the prefix rule), ያ "that" also matches ዚያ
//   - if the value alone came out with a prefix or ending of its own (one of the scorer's
//     single-letter ones, lib/canon.mjs amVariants), the bare form is tried too
//   - a value of several words is also tried written as one word (ስፖርት ኔት = ስፖርትኔት): word
//     spacing of transliterated names and compounds varies in Amharic
// The span returned covers WHOLE words of the sentence, affixes included, so the gold argument
// is always words the request contains; the real am-ET MASSIVE annotations mostly do the same
// ([place_name : በአዳማ], [relation : ለእናቴ], [artist_name : የቴዲ አፍሮን]), and the scorer folds a
// single-letter prefix and ending (lib/canon.mjs canonTokens), so a prediction with or without
// them scores the same.
//
// Times: a period-of-day word just before the span (ከጠዋቱ "in the morning", ከምሽቱ, ከሰዓት በኋላ...)
// and an hour word or am/pm just after it (ሰዓት, ኤ.ኤም., ፒ.ኤም.) are added to the span, as
// in the am-ET annotations ("[time : ዘጠኝ ኤ. ኤም.]", "[time : ስምንት ሰዓት]").
// Tested by scripts/test-align-am.mjs.
import { ethiopicFold, amVariants } from './canon.mjs'

export const PREFIXES = ['እንደ', 'እስከ', 'ስለ', 'ወደ', 'ከነ', 'በ', 'ለ', 'የ', 'ከ']
export const SUFFIX_CHARS = new Set(['ን', 'ው', 'ዉ', 'ዋ', 'ዎ', 'ም', 'ስ', 'ና', 'ዬ', 'ህ', 'ሽ', 'ኝ', 'ች', 'ቹ', 'ቸ', 'ቻ', 'ቿ', 'ኦ', 'ኡ', 'ኛ', 'ቱ', 'ቷ', 'ቴ', 'ያ'])
const MAX_SUFFIX = 3
const fold = (s) => ethiopicFold(String(s).normalize('NFKC').toLowerCase())
const WORD = /[\p{L}\p{N}\p{M}]+/gu
const isEth = (c) => c >= 0x1200 && c <= 0x137f
const sixth = (c) => isEth(c) && (c - 0x1200) % 8 === 5
const sameRow = (a, b) => isEth(a) && isEth(b) && (a - 0x1200) >> 3 === (b - 0x1200) >> 3
const FUSED_ORDERS = new Set([1, 3, 4, 6, 7]) // u, a, e, o, wa
const DEMONSTRATIVE = { ይህ: ['ይህ', 'ዚህ'], ያ: ['ያ', 'ዚያ'] }

const chars = (s) => [...s]
// does sentence word w end like value word v (v at the start of w), with suffix rules?
function stemMatch (w, v, suffix) {
  if (w === v) return true
  if (!suffix) return false
  const W = chars(w); const V = chars(v)
  if (V.length < 2 || W.length < V.length) return false
  for (let i = 0; i < V.length - 1; i++) if (W[i] !== V[i]) return false
  const a = V.at(-1).codePointAt(0); const b = W[V.length - 1].codePointAt(0)
  if (a !== b && !(sixth(a) && sameRow(a, b) && FUSED_ORDERS.has((b - 0x1200) % 8))) return false
  const tail = W.slice(V.length)
  return tail.length <= MAX_SUFFIX && tail.every((c) => SUFFIX_CHARS.has(c))
}
function wordMatch (w, v, { prefix, suffix }, depth = 0) {
  const forms = DEMONSTRATIVE[v] || [v]
  for (const f of forms) if (stemMatch(w, f, suffix)) return true
  if (prefix && depth < 2) {
    for (const p of PREFIXES) if (w.startsWith(p) && chars(w).length > chars(p).length && wordMatch(w.slice(p.length), v, { prefix, suffix }, depth + 1)) return true
  }
  return false
}
// words of a string with their positions
export const wordsOf = (s) => [...s.matchAll(WORD)].map((m) => ({ text: m[0], f: fold(m[0]), start: m.index, end: m.index + m[0].length }))

// The bare form of a value: one of the scorer's single-letter prefixes off the first word and
// one of its endings off the last (amVariants), when the value alone came out inflected.
function bare (vt) {
  if (!vt.length) return null
  const out = [...vt]
  const first = amVariants(out[0]); if (first.length > 1) out[0] = first[1]
  const lastV = amVariants(out.at(-1)); const noSuf = lastV.find((x) => x !== out.at(-1) && out.at(-1).startsWith(x))
  if (noSuf && chars(noSuf).length >= 2) out[out.length - 1] = noSuf
  return out.join(' ') === vt.join(' ') ? null : out
}

// Finds value in sentence. Returns { start, end, form: 'exact' | 'affix' | 'bare' | 'joined' } or null.
export function findSpanAm (sentence, value) {
  const S = wordsOf(sentence)
  const vt0 = wordsOf(value).map((w) => w.f)
  if (!vt0.length || !S.length) return null
  for (const [vt, form] of [[vt0, null], [bare(vt0), 'bare'], [vt0.length > 1 ? [vt0.join('')] : null, 'joined']]) {
    if (!vt) continue
    const n = vt.length
    for (let i = 0; i + n <= S.length; i++) {
      let ok = true; let exact = true
      for (let k = 0; k < n && ok; k++) {
        const w = S[i + k].f; const v = vt[k]
        if (w === v) continue
        exact = false
        ok = wordMatch(w, v, { prefix: k === 0, suffix: k === n - 1 })
      }
      if (ok) return { start: S[i].start, end: S[i + n - 1].end, form: form || (exact ? 'exact' : 'affix') }
    }
  }
  return null
}

// period-of-day words that come before an Amharic clock time, folded
const PERIOD_BEFORE = new Set(['ጠዋት', 'ጠዋቱ', 'ከጠዋቱ', 'በጠዋት', 'በጠዋቱ', 'ጧት', 'በጧት', 'ማለዳ', 'በማለዳ', 'ከሰአት', 'ከሰአቱ', 'ከምሽቱ', 'ምሽት', 'በምሽት', 'በምሽቱ', 'ማታ', 'በማታ', 'ከማታው', 'ሌሊት', 'ከሌሊቱ', 'በሌሊት', 'በሌሊቱ', 'ከቀኑ', 'በቀኑ', 'ንጋት', 'ከንጋቱ', 'ረፋድ', 'ከረፋዱ'].map(fold))
const HOUR_AFTER = new Set(['ሰዓት', 'ሰዓቱ'].map(fold))
// Widens a time span by the period word before it and the hour word or am/pm after it.
export function widenTimeAm (sentence, span) {
  const S = wordsOf(sentence)
  let i = S.findIndex((w) => w.start === span.start); let j = S.findIndex((w) => w.end === span.end)
  if (i < 0 || j < 0) return span
  if (i >= 2 && S[i - 1].f === fold('በኋላ') && S[i - 2].f === fold('ከሰዓት')) i -= 2 // ከሰዓት በኋላ "in the afternoon"
  else if (i >= 1 && PERIOD_BEFORE.has(S[i - 1].f)) i -= 1
  const inSpan = S.slice(i, j + 1).map((w) => w.f)
  if (j + 1 < S.length && HOUR_AFTER.has(S[j + 1].f) && !inSpan.some((w) => HOUR_AFTER.has(w))) j += 1
  if (j + 2 < S.length && ['ኤ', 'ፒ'].includes(S[j + 1].f) && S[j + 2].f === 'ኤም') j += 2 // ኤ. ኤም. / ፒ. ኤም.
  else if (j + 1 < S.length && ['ኤኤም', 'ፒኤም'].includes(S[j + 1].f)) j += 1
  return { ...span, start: S[i].start, end: S[j].end }
}
