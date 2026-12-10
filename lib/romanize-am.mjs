// Rough romanization of Ge'ez script and a consonant-skeleton similarity, used by
// scripts/build-night.mjs (Amharic) to tell a transliterated name (ካሪ ጆቤ for "kari jobe") from a
// translated one (ልዑል "prince" for the artist Prince, እውነተኛ ፍቅር for the song "true love"): the
// Swahili rule keeps names only as written, Amharic cannot (names are always respelled in Ge'ez),
// so a name is kept when its Ge'ez spelling sounds like the English one.
// Skeleton: consonants only, in order, with sounds that the two scripts spell differently merged
// (c before e, i, y -> s; other c, q, ck, ch -> k; ph -> f; sh -> s; x -> ks; v -> b; th -> t; z -> s; tz/ts -> s), and h, w, y and
// the glottal stop dropped. Similarity: 1 - edit distance / longer skeleton.
import { ethiopicFold } from './canon.mjs'

// consonant of each 8-cell row, from U+1200 (ሀ) to U+1357 (ፐ); rows of labialized forms (ቈ, ኈ, ኰ, ዀ, ጐ) get their base consonant
const ROWS = ['h', 'l', 'h', 'm', 's', 'r', 's', 'sh', 'q', 'q', 'q', 'q', 'b', 'v', 't', 'ch', 'h', 'h', 'n', 'ny', '', 'k', 'k', 'h', 'h', 'w', '', 'z', 'zh', 'y', 'd', 'd', 'j', 'g', 'g', 'g', 't', 'ch', 'p', 'ts', 'ts', 'f', 'p']
const VOWEL = ['e', 'u', 'i', 'a', 'e', '', 'o', 'wa']
export function romanize (s) {
  let out = ''
  for (const ch of ethiopicFold(String(s).normalize('NFKC').toLowerCase())) {
    const c = ch.codePointAt(0)
    if (c >= 0x1200 && c <= 0x1357) { const r = (c - 0x1200) >> 3; out += (ROWS[r] ?? '') + VOWEL[(c - 0x1200) % 8] } else out += ch
  }
  return out
}
export function skeleton (latin) {
  return String(latin).toLowerCase().replace(/[^a-z]/g, '')
    .replace(/c(?=[eiy])/g, 's').replace(/ck|ch|c|q/g, 'k').replace(/ph/g, 'f').replace(/sh/g, 's').replace(/x/g, 'ks').replace(/v/g, 'b')
    .replace(/th/g, 't').replace(/tz|ts|z/g, 's').replace(/zh/g, 's')
    .replace(/[aeiouhwy]/g, '').replace(/(.)\1+/g, '$1')
}
function lev (a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
// how much a Ge'ez spelling sounds like an English name, 0 to 1
export function soundsLike (geez, english) {
  const a = skeleton(romanize(geez)); const b = skeleton(english)
  if (!a.length || !b.length) return a === b ? 1 : 0
  return 1 - lev(a, b) / Math.max(a.length, b.length)
}

// Number words are translated, not respelled, and that is how Amharic says a station or a song
// number (am-ET: [radio_name : ዘጠና ሰባት ነጥብ አንድ]); the scorer turns them into digits. They are
// set aside on both sides before the names are compared.
const EN_NUM = new Set(['zero', 'oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'point', 'and'])
const AM_NUM = new Set(['አንድ', 'ሁለት', 'ሶስት', 'ሦስት', 'አራት', 'አምስት', 'ስድስት', 'ሰባት', 'ስምንት', 'ዘጠኝ', 'አስር', 'አሥር', 'አስራ', 'አሥራ', 'ሀያ', 'ሃያ', 'ሰላሳ', 'ሠላሳ', 'አርባ', 'ሀምሳ', 'ሃምሳ', 'ስልሳ', 'ስድሳ', 'ሰባ', 'ሰማንያ', 'ዘጠና', 'መቶ', 'ሺ', 'ሺህ', 'ነጥብ', 'እና', 'ኦህ', 'ዜሮ'].map((w) => ethiopicFold(w)))
const words = (s) => String(s).normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
// A name value translated alone into Ge'ez (geez) against its English original: how much it sounds
// like it, number words aside (1 when both are only numbers).
export function nameSimilarity (geez, english) {
  const e = words(english).filter((w) => !EN_NUM.has(w) && !/^\d+$/.test(w)).join(' ')
  const g = words(geez).filter((w) => !AM_NUM.has(ethiopicFold(w)) && !/^\d+$/.test(w)).join(' ')
  if (!e && !g) return 1
  return soundsLike(g, e)
}
