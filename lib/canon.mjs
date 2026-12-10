// Per-language canonicalisers for the semantic scorer (lib/score.mjs).
// Languages: en (English), sw (Swahili), am (Amharic), es (Spanish).
//
// A value is reduced to canonical tokens: lower case, punctuation removed (Ethiopic
// punctuation and the inverted Spanish marks too), Spanish and English accents removed
// (NFD, combining marks dropped), Ethiopic homophone letters merged, number words turned
// into digits, day, month, date and relation words mapped to one English token, and
// articles, possessives and connectives dropped. Times are parsed to a set of possible
// clock times (Swahili and Ethiopian clocks counted from 6 am, 12-hour readings without
// am or pm kept as both) or a duration. Tested by scripts/test-score.mjs.

// ---------- characters ----------
const ETHIOPIC_PUNCT = /[፠-፨]/g // ፠ ፡ ። ፣ ፤ ፥ ፦ ፧ ፨
// Ethiopic letters that spell the same sound: ሐ, ኀ -> ሀ ; ሠ -> ሰ ; ዐ -> አ ; ፀ -> ጸ ;
// and the 4th order of ሀ and አ (ሃ, ኣ) -> 1st order, as spelling varies freely.
export function ethiopicFold (s) {
  let out = ''
  for (const ch of s) {
    let c = ch.codePointAt(0)
    if (c >= 0x1210 && c <= 0x1217) c = c - 0x1210 + 0x1200
    else if (c >= 0x1280 && c <= 0x1287) c = c - 0x1280 + 0x1200
    else if (c >= 0x1220 && c <= 0x1227) c = c - 0x1220 + 0x1230
    else if (c >= 0x12d0 && c <= 0x12d7) c = c - 0x12d0 + 0x12a0
    else if (c >= 0x1340 && c <= 0x1347) c = c - 0x1340 + 0x1338
    if (c === 0x1203) c = 0x1200
    if (c === 0x12a3) c = 0x12a0
    out += String.fromCodePoint(c)
  }
  return out
}
export const stripAccents = (s) => s.normalize('NFD').replace(/\p{M}+/gu, '').normalize('NFC')

// Lower case, accents and punctuation removed, abbreviations with dots joined
// ("p. m." -> "pm", "f.m." -> "fm", "ኤ. ኤም." -> "ኤኤም").
export function basic (v, lang) {
  let s = String(v ?? '').normalize('NFKC').toLowerCase().replace(/[’`´]/g, "'")
  if (lang !== 'am') s = stripAccents(s)
  s = ethiopicFold(s).replace(ETHIOPIC_PUNCT, ' ').replace(/[¿¡]/g, ' ')
  // single letters followed by dots: a. m. / f.m. / c. n. n. / ኤ.ኤም.
  s = s.replace(/(?<=^|\s)(?:\p{L}{1,2}\.\s*)+\p{L}{1,2}\.?(?=\s|$)/gu, (m) => m.replace(/[.\s]+/g, '') + ' ')
  s = s.replace(/(\d)[.,](\d)/g, '$1\u0000$2') // keep decimal points
  s = s.replace(/'s\b/g, '').replace(/'/g, '')
  s = s.replace(/[^\p{L}\p{N}\u0000@:\s&]/gu, ' ').replace(/\u0000/g, '.')
  return s.replace(/\s+/g, ' ').trim()
}

// ---------- numbers ----------
const UNITS = {
  en: { zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 },
  sw: { sifuri: 0, moja: 1, mbili: 2, tatu: 3, nne: 4, tano: 5, sita: 6, saba: 7, nane: 8, tisa: 9, kumi: 10, mawili: 2, matatu: 3, manne: 4, matano: 5 },
  es: { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 },
  am: { 'አንድ': 1, 'ሁለት': 2, 'ሶስት': 3, 'አራት': 4, 'አምስት': 5, 'ስድስት': 6, 'ሰባት': 7, 'ስምንት': 8, 'ዘጠኝ': 9, 'አስር': 10 }
}
const TENS = {
  en: { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 },
  sw: { ishirini: 20, thelathini: 30, arobaini: 40, hamsini: 50, sitini: 60, sabini: 70, themanini: 80, tisini: 90 },
  es: { veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 },
  am: { 'ሀያ': 20, 'ሰላሳ': 30, 'አርባ': 40, 'ሀምሳ': 50, 'ስልሳ': 60, 'ስድሳ': 60, 'ሰባ': 70, 'ሰማንያ': 80, 'ዘጠና': 90 }
}
// hundreds written as one word (Spanish)
const HUNDREDS_WORD = { es: { cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900 } }
const HUNDRED = { en: ['hundred'], sw: ['mia'], es: [], am: ['መቶ'] }
const THOUSAND = { en: ['thousand'], sw: ['elfu'], es: ['mil'], am: ['ሺ', 'ሺህ'] }
const AND = { en: ['and'], sw: ['na'], es: ['y'], am: ['እና'] }
const POINT = { en: ['point'], sw: ['nukta', 'pointi'], es: ['punto', 'coma'], am: ['ነጥብ'] }
// Amharic "teen" prefix: አስራ አንድ = 11
const TEEN_PREFIX = { am: ['አስራ'] }
// ordinals -> cardinal value
const ORDINALS = {
  en: { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30 },
  sw: { kwanza: 1 },
  es: { primero: 1, primer: 1, primera: 1, segundo: 2, segunda: 2, tercero: 3, tercer: 3, tercera: 3 },
  am: { 'አንደኛ': 1, 'መጀመሪያ': 1, 'የመጀመሪያ': 1, 'ሁለተኛ': 2, 'ሶስተኛ': 3, 'አራተኛ': 4, 'አምስተኛ': 5, 'ስድስተኛ': 6, 'ሰባተኛ': 7, 'ስምንተኛ': 8, 'ዘጠነኛ': 9, 'አስረኛ': 10, 'ሀያኛ': 20, 'ሰላሳኛ': 30 }
}
const DIGIT_ORD = /^(\d+)(st|nd|rd|th|º|ª|o|a)$/

// Amharic attaches prepositions (በ at, ለ for, የ of, ከ from) and suffixes (ን object,
// ው the, ዬ/ቴ my): try the word as is, then without them, when looking up a lexicon.
const AM_PREFIX = ['በ', 'ለ', 'የ', 'ከ']
const AM_SUFFIX = ['ን', 'ው', 'ዬ']
export function amVariants (w) {
  const out = [w]
  const pre = AM_PREFIX.find((p) => w.startsWith(p) && w.length > 2)
  const core = pre ? w.slice(1) : w
  if (pre) out.push(core)
  for (const x of [w, core]) { const suf = AM_SUFFIX.find((s) => x.endsWith(s) && x.length > 2); if (suf) out.push(x.slice(0, -1)) }
  return [...new Set(out)]
}
function lookup (table, w, lang) {
  if (!table) return undefined
  if (w in table) return table[w]
  if (lang === 'am') for (const v of amVariants(w)) if (v in table) return table[v]
  return undefined
}

// Turns runs of number words into digits: "one hundred and six point nine" -> "106.9",
// "mia moja na sita" -> "106", "ciento uno punto nueve" -> "101.9", "ዘጠኝ መቶ ሰላሳ ሰባት" -> "937".
// A smaller-or-equal magnitude after a unit starts a new number ("six thirty" -> "6 30").
export function numbersToDigits (tokens, lang) {
  if (lang === 'am') {
    const known = (x) => x in UNITS.am || x in TENS.am || HUNDRED.am.includes(x) || THOUSAND.am.includes(x) || TEEN_PREFIX.am.includes(x) || x in ORDINALS.am
    tokens = tokens.map((w) => (known(w) ? w : amVariants(w).find(known) ?? w))
  }
  const out = []
  let i = 0
  const U = UNITS[lang] || {}; const T = TENS[lang] || {}; const HW = HUNDREDS_WORD[lang] || {}
  const isNumWord = (w) => lookup(U, w, lang) !== undefined || lookup(T, w, lang) !== undefined || lookup(HW, w, lang) !== undefined || (HUNDRED[lang] || []).includes(w) || (THOUSAND[lang] || []).includes(w) || (TEEN_PREFIX[lang] || []).includes(w) || /^\d+$/.test(w)
  while (i < tokens.length) {
    const w = tokens[i]
    const ord = lookup(ORDINALS[lang], w, lang) ?? lookup(ORDINALS.en, w, 'en')
    if (!isNumWord(w)) {
      const dm = w.match(DIGIT_ORD)
      if (dm) { out.push(String(Number(dm[1]))); i++; continue }
      if (ord !== undefined) { out.push(String(ord)); i++; continue }
      out.push(w); i++; continue
    }
    // parse one number
    let total = 0; let cur = 0; let last = Infinity; let pendingMul = 0; let used = 0; let teen = false
    while (i < tokens.length) {
      const t = tokens[i]
      if ((AND[lang] || []).includes(t) && used > 0 && i + 1 < tokens.length && isNumWord(tokens[i + 1])) { i++; continue }
      if ((TEEN_PREFIX[lang] || []).includes(t)) { if (last <= 10) break; cur += 10; last = 10; teen = true; used++; i++; continue }
      let v = /^\d+$/.test(t) ? Number(t) : lookup(U, t, lang) ?? lookup(T, t, lang) ?? lookup(HW, t, lang)
      if (v === undefined) {
        // a trailing ordinal inside a number: "twenty first"
        const o = lookup(ORDINALS[lang], t, lang) ?? lookup(ORDINALS.en, t, 'en')
        if (o !== undefined && o < 10 && last >= 10 && last < 100) { cur += o; used++; i++ }
        else if ((HUNDRED[lang] || []).includes(t)) {
          if (lang === 'sw') { pendingMul = 100; used++; i++; continue }
          cur = (cur || 1) * 100; last = 100; used++; i++; continue
        } else if ((THOUSAND[lang] || []).includes(t)) {
          if (lang === 'sw') { total += cur; cur = 0; pendingMul = 1000; used++; i++; continue }
          total += (cur || 1) * 1000; cur = 0; last = 1000; used++; i++; continue
        }
        break
      }
      const mag = v >= 100 ? 100 : v >= 20 ? 20 : v >= 10 && !teen ? 10 : 1
      if (pendingMul) { cur += v * pendingMul; pendingMul = 0; last = 100; used++; i++; continue }
      if (used > 0 && mag >= last && !(last === 100 && mag < 100) && !(last === 1000)) break
      if (used > 0 && last === 1 && mag === 1) break
      cur += v; last = mag; used++; i++; teen = false
      if (/^\d+$/.test(t)) break
    }
    if (pendingMul) cur += pendingMul
    let num = String(total + cur)
    // decimals: "point nine"
    if (i < tokens.length - 1 && (POINT[lang] || []).includes(tokens[i]) && (lookup(U, tokens[i + 1], lang) !== undefined || /^\d$/.test(tokens[i + 1]))) {
      i++; let dec = ''
      while (i < tokens.length) { const d = /^\d$/.test(tokens[i]) ? Number(tokens[i]) : lookup(U, tokens[i], lang); if (d === undefined || d > 9) break; dec += d; i++ }
      num += '.' + dec
    }
    if (used === 0) { out.push(w); i++; continue }
    out.push(num)
  }
  return out
}

// ---------- lexicon: words that mean the same thing -> one English token ----------
// Multi-word entries are matched first. Values that are names are never mapped.
const LEX = {
  en: { today: 'today', todays: 'today', tonight: 'today', tomorrow: 'tomorrow', tomorrows: 'tomorrow', yesterday: 'yesterday', mondays: 'monday', tuesdays: 'tuesday', wednesdays: 'wednesday', thursdays: 'thursday', fridays: 'friday', saturdays: 'saturday', sundays: 'sunday', weekend: 'weekend', mother: 'mom', mum: 'mom', mommy: 'mom', father: 'dad', daddy: 'dad', grandmother: 'grandma', grandfather: 'grandpa', bosses: 'boss', employer: 'boss', politics: 'politics', political: 'politics', politic: 'politics', meetings: 'meeting', appointments: 'appointment', events: 'event', jan: 'january', feb: 'february', mar: 'march', apr: 'april', jun: 'june', jul: 'july', aug: 'august', sep: 'september', sept: 'september', oct: 'october', nov: 'november', dec: 'december', 'coming': 'next', upcoming: 'next', environmental: 'environment' },
  sw: { leo: 'today', kesho: 'tomorrow', jana: 'yesterday', jumatatu: 'monday', jumanne: 'tuesday', jumatano: 'wednesday', alhamisi: 'thursday', ijumaa: 'friday', jumamosi: 'saturday', jumapili: 'sunday', wiki: 'week', wikendi: 'weekend', 'mwisho wa wiki': 'weekend', mwezi: 'month', mwaka: 'year', ijayo: 'next', ujao: 'next', inayokuja: 'next', januari: 'january', februari: 'february', machi: 'march', aprili: 'april', mei: 'may', juni: 'june', julai: 'july', agosti: 'august', septemba: 'september', oktoba: 'october', novemba: 'november', desemba: 'december', decemba: 'december', mama: 'mom', baba: 'dad', bosi: 'boss', mabosi: 'boss', mwajiri: 'boss', bibi: 'grandma', babu: 'grandpa', rafiki: 'friend', familia: 'family', siasa: 'politics', biashara: 'business', michezo: 'sports', teknolojia: 'tech', mkutano: 'meeting', mikutano: 'meeting', miadi: 'appointment', 'siku ya kuzaliwa': 'birthday', sherehe: 'party', tukio: 'event', matukio: 'event', 'gari la moshi': 'train', treni: 'train', basi: 'bus', teksi: 'taxi', mazingira: 'environment' },
  es: { hoy: 'today', manana: 'tomorrow', ayer: 'yesterday', lunes: 'monday', martes: 'tuesday', miercoles: 'wednesday', jueves: 'thursday', viernes: 'friday', sabado: 'saturday', sabados: 'saturday', domingo: 'sunday', domingos: 'sunday', semana: 'week', 'fin de semana': 'weekend', mes: 'month', ano: 'year', proximo: 'next', proxima: 'next', siguiente: 'next', 'que viene': 'next', enero: 'january', febrero: 'february', marzo: 'march', abril: 'april', mayo: 'may', junio: 'june', julio: 'july', agosto: 'august', septiembre: 'september', setiembre: 'september', octubre: 'october', noviembre: 'november', diciembre: 'december', mama: 'mom', madre: 'mom', papa: 'dad', padre: 'dad', jefe: 'boss', jefa: 'boss', jefes: 'boss', empleador: 'boss', abuela: 'grandma', abuelo: 'grandpa', amigo: 'friend', amiga: 'friend', familia: 'family', politica: 'politics', negocios: 'business', deportes: 'sports', tecnologia: 'tech', reunion: 'meeting', reuniones: 'meeting', cita: 'appointment', citas: 'appointment', cumpleanos: 'birthday', fiesta: 'party', evento: 'event', eventos: 'event', tren: 'train', autobus: 'bus', medio: 'environment', 'medio ambiente': 'environment' },
  am: { 'ኤፍኤም': 'fm', 'ኤኤም': 'am', 'ፒኤም': 'pm', 'ዛሬ': 'today', 'ነገ': 'tomorrow', 'ትናንት': 'yesterday', 'ሰኞ': 'monday', 'ማክሰኞ': 'tuesday', 'ረቡእ': 'wednesday', 'ረቡ': 'wednesday', 'እሮብ': 'wednesday', 'ሀሙስ': 'thursday', 'አርብ': 'friday', 'ቅዳሜ': 'saturday', 'እሁድ': 'sunday', 'ሳምንት': 'week', 'ቅዳሜ እና እሁድ': 'weekend', 'ቅዳሜና እሁድ': 'weekend', 'ወር': 'month', 'ወርሀ': 'month', 'አመት': 'year', 'ቀጣይ': 'next', 'የሚቀጥለው': 'next', 'ሚቀጥለው': 'next', 'የሚመጣው': 'next', 'ጥር': 'january', 'የካቲት': 'february', 'መጋቢት': 'march', 'ሚያዝያ': 'april', 'ሚያዚያ': 'april', 'ግንቦት': 'may', 'ሰኔ': 'june', 'ሀምሌ': 'july', 'ነሀሴ': 'august', 'መስከረም': 'september', 'ጥቅምት': 'october', 'ህዳር': 'november', 'ታህሳስ': 'december', 'እናት': 'mom', 'እናቴ': 'mom', 'አባት': 'dad', 'አባቴ': 'dad', 'አለቃ': 'boss', 'አለቃዬ': 'boss', 'አለቆቼ': 'boss', 'ቀጣሪ': 'boss', 'አያት': 'grandma', 'ሴት አያት': 'grandma', 'ወንድ አያት': 'grandpa', 'ጓደኛ': 'friend', 'ጓደኛዬ': 'friend', 'ቤተሰብ': 'family', 'ቤተሰቤ': 'family', 'ፖለቲካ': 'politics', 'ንግድ': 'business', 'ስፖርት': 'sports', 'ስብሰባ': 'meeting', 'ቀጠሮ': 'appointment', 'ልደት': 'birthday', 'ድግስ': 'party', 'ፓርቲ': 'party', 'ባቡር': 'train', 'አውቶቡስ': 'bus', 'ታክሲ': 'taxi', 'አካባቢ': 'environment' }
}
// Dropped everywhere: articles, possessives, connectives, "this".
const STOP = {
  en: ['the', 'a', 'an', 'my', 'our', 'your', 'of', 'on', 'for', 'to', 'this', 'in', 'at', 'news', 'music', 'songs', 'song', 'by', 'from'],
  sw: ['ya', 'wa', 'za', 'la', 'cha', 'kwa', 'yangu', 'wangu', 'changu', 'langu', 'zangu', 'yako', 'hii', 'huu', 'hiki', 'hili', 'tarehe', 'siku', 'habari', 'muziki', 'nyimbo', 'wimbo', 'katika', 'kutoka', 'kwenda'],
  es: ['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'de', 'del', 'mi', 'mis', 'tu', 'su', 'a', 'al', 'en', 'este', 'esta', 'para', 'noticias', 'musica', 'canciones', 'cancion', 'por'],
  am: ['ይህ', 'ይህን', 'በዚህ', 'የዚህ', 'የዚህን', 'ዚህ', 'ዜና', 'ሙዚቃ', 'ዘፈን', 'ቀን']
}
// Extra filler words for one argument: "pacific standard time" -> "pacific".
const ARG_STOP = {
  place: ['standard', 'time', 'zone', 'saa', 'za', 'hora', 'horaria', 'zona', 'ሰአት', 'ጊዜ', 'ክልል'],
  station: ['radio', 'redio', 'station', 'channel', 'kituo', 'emisora', 'ሬዲዮ', 'ራድዮ', 'ሬድዮ', 'ጣቢያ'],
  genre: ['music', 'muziki', 'musica', 'ሙዚቃ']
}

function applyLexicon (tokens, lang) {
  const lex = { ...LEX.en, ...(LEX[lang] || {}) }
  const multi = Object.keys(lex).filter((k) => k.includes(' ')).sort((a, b) => b.split(' ').length - a.split(' ').length)
  const out = []
  for (let i = 0; i < tokens.length;) {
    const m = multi.find((k) => { const ks = k.split(' '); return ks.every((x, j) => tokens[i + j] === x || (lang === 'am' && tokens[i + j] && amVariants(tokens[i + j]).includes(x))) })
    if (m) { out.push(lex[m]); i += m.split(' ').length; continue }
    const v = lookup(lex, tokens[i], lang)
    out.push(v ?? tokens[i]); i++
  }
  return out
}

// email spoken out: "joseph at gmail dot com", "jose arroba gmail punto com"
const AT = ['at', 'arroba', 'አት', '@']; const DOT = ['dot', 'punto', 'nukta', 'ዶት']
export function emailCanon (v, lang) {
  const t = basic(String(v ?? '').replace(/(\w)\.(?=\w)/g, '$1 dot '), lang).replace(/@/g, ' @ ').split(' ').filter(Boolean)
  if (!t.some((x) => AT.includes(x)) || !(t.some((x) => DOT.includes(x)) || /\.\w+$/.test(String(v)))) return null
  return t.map((x) => (AT.includes(x) ? '@' : DOT.includes(x) ? '.' : x)).join('').replace(/\.+/g, '.')
}

// Canonical tokens of a value (not for times; see canonTime).
export function canonTokens (v, lang, argName = '') {
  const email = (argName === 'to' || argName === 'sender') ? emailCanon(v, lang) : null
  if (email) return [email]
  let t = basic(v, lang).split(' ').filter(Boolean)
  t = applyLexicon(t, lang)
  t = numbersToDigits(t, lang)
  if (lang !== 'en') t = numbersToDigits(t, 'en')
  const stop = new Set([...(STOP.en), ...(STOP[lang] || []), ...(ARG_STOP[argName] || [])])
  let out = t.filter((w) => !stop.has(w) && !(lang === 'am' && amVariants(w).some((x) => stop.has(x))))
  if (out.length === 0) out = t // never reduce a value to nothing
  // Amharic: compare words without attached prepositions and suffixes
  if (lang === 'am') out = out.map((w) => (/^[a-z0-9.@]+$/.test(w) ? w : amVariants(w).at(-1)))
  // station numbers: "93.7" and "937" are the same spoken number
  if (argName === 'station') out = out.map((w) => (/^\d+\.\d+$/.test(w) ? w.replace('.', '') : w))
  return out
}

// ---------- times ----------
// Returns { abs: Set of minutes after midnight, rel: Set of minutes from now } or null.
const PERIODS = {
  morning: ['am', 'asubuhi', 'alfajiri', 'manana', 'madrugada', 'ኤኤም', 'ጠዋት', 'ጠዋቱ', 'ጧት', 'ንጋት'],
  day: ['mchana'],
  afternoon: ['pm', 'alasiri', 'jioni', 'tarde', 'ፒኤም', 'ከሰአት', 'ምሽት', 'ማታ'],
  night: ['usiku', 'noche', 'ሌሊት', 'night', 'tonight', 'evening'],
  noon: ['noon', 'mediodia']
}
const PERIOD_OF = Object.fromEntries(Object.entries(PERIODS).flatMap(([p, ws]) => ws.map((w) => [w, p])))
const inPeriod = (m, p) => { const h = Math.floor(m / 60); return p === 'morning' ? h < 12 : p === 'day' ? h >= 9 && h <= 17 : p === 'afternoon' ? h >= 12 : p === 'night' ? h >= 18 || h < 5 : p === 'noon' ? h >= 11 && h <= 14 : true }
const DUR_HOUR = ['hour', 'hours', 'hr', 'hrs', 'saa', 'masaa', 'hora', 'horas', 'ሰአት', 'ሰአታት']
const DUR_MIN = ['minute', 'minutes', 'min', 'mins', 'dakika', 'minuto', 'minutos', 'ደቂቃ', 'ደቂቃዎች']
const HALF = ['half', 'nusu', 'media', 'medio', 'ግማሽ', 'ተኩል']
const QUARTER = ['quarter', 'robo', 'cuarto', 'ሩብ']
const FILLER_T = new Set(['at', 'in', 'for', 'by', 'oclock', 'clock', 'o', 'kamili', 'en', 'punto', 'las', 'la', 'a', 'de', 'del', 'y', 'na', 'and', 'from', 'now', 'baada', 'ya', 'dentro', 'around', 'about', 'approximately', 'karibu', 'kama'])

export function canonTime (v, lang) {
  let raw = basic(v, lang)
  if (!raw) return null
  raw = raw.replace(/(\d)(am|pm)\b/g, '$1 $2').replace(/\b(\d{1,2}):(\d{2})(?::00)?\b/g, '$1 : $2')
  let t = raw.split(' ').filter(Boolean)
  if (lang === 'am') t = t.map((w) => (PERIOD_OF[w] || DUR_HOUR.includes(w) || DUR_MIN.includes(w) || HALF.includes(w)) ? w : (amVariants(w).find((x) => PERIOD_OF[x] || DUR_HOUR.includes(x) || DUR_MIN.includes(x) || HALF.includes(x) || lookup(UNITS.am, x, 'am') !== undefined || lookup(TENS.am, x, 'am') !== undefined) ?? w))
  // Amharic "ከሰአት በኋላ" (afternoon) and Spanish "de la tarde" reduce to their period word
  let period = null
  for (const w of t) if (PERIOD_OF[w]) period = period || PERIOD_OF[w]
  if (t.includes('ከሰአት') && t.some((w) => w.startsWith('በኋላ'))) period = 'afternoon'
  const hasLocalClock = (lang === 'sw' && (t[0] === 'saa' || t.includes('saa'))) || lang === 'am'
  const digitsGiven = t.some((w) => /^\d/.test(w))
  const words = t.filter((w) => !PERIOD_OF[w] && !FILLER_T.has(w) && !w.startsWith('በኋላ'))
  const out = { abs: new Set(), rel: new Set() }
  const halfIn = words.some((w) => HALF.includes(w)); const quarterIn = words.some((w) => QUARTER.includes(w))
  const minusQuarter = (lang === 'sw' && words.includes('kasoro')) || (lang === 'es' && words.includes('menos')) || (lang === 'en' && words.includes('to') && quarterIn)
  const nums = numbersToDigits(words.filter((w) => !HALF.includes(w) && !QUARTER.includes(w) && w !== 'kasoro' && w !== 'menos' && w !== ':' && !DUR_HOUR.includes(w) && !DUR_MIN.includes(w) && !['past', 'after', 'to', 'saa'].includes(w)), lang)
    .flatMap((w) => (lang !== 'en' ? numbersToDigits([w], 'en') : [w])).filter((w) => /^\d+(\.\d+)?$/.test(w)).map(Number)
  const hasHourWord = words.some((w) => DUR_HOUR.includes(w)); const hasMinWord = words.some((w) => DUR_MIN.includes(w))
  // durations: "half an hour", "nusu saa", "media hora", "thirty minutes", "two hours", "saa moja" (also 7 o'clock)
  if (hasMinWord && nums.length) out.rel.add(nums[0])
  if (hasHourWord && !hasMinWord && !period) {
    if (halfIn && nums.length === 0) out.rel.add(30)
    else if (nums.length === 1 && Number.isInteger(nums[0])) out.rel.add(nums[0] * 60 + (halfIn ? 30 : 0))
    else if (nums.length === 0 && /^(an|a|one|una|un)$/.test(words[0] || '')) out.rel.add(60)
  }
  if (lang === 'en' && /^(an|a)$/.test(words[0] || '') && hasHourWord) out.rel.add(60)
  // clock times
  if (nums.length >= 1 && nums.length <= 3 && nums.every((n) => Number.isInteger(n))) {
    let h = nums[0]; let m = 0
    if (nums.length >= 2) m = nums.slice(1).reduce((a, b) => a + b, 0)
    if (h >= 100 && nums.length === 1) { m = h % 100; h = Math.floor(h / 100) } // "five hundred and thirty" -> 5:30, "0730"
    if (halfIn) m = 30
    if (quarterIn) m = minusQuarter ? 45 : 15
    if (m < 60 && h <= 24) {
      const cands = []
      const exact24 = /\b0\d\s?:/.test(raw) || h > 12
      const hourReadings = []
      if (minusQuarter) { h = h - 1 }
      if (exact24 && !minusQuarter) hourReadings.push(h % 24)
      else {
        // western reading, both halves of the day
        const western = [h % 12, (h % 12) + 12]
        // local reading (Swahili and Ethiopian clocks start at 6): saa moja = 7
        const local = [((h % 12) + 6) % 12, ((h % 12) + 6) % 12 + 12]
        const wordNumbers = !digitsGiven
        if (lang === 'sw' && hasLocalClock && wordNumbers) hourReadings.push(...local)
        else if (lang === 'sw' && hasLocalClock) hourReadings.push(...local, ...western)
        else if (lang === 'am' && !t.includes('ኤኤም') && !t.includes('ፒኤም')) hourReadings.push(...western, ...local)
        else hourReadings.push(...western)
      }
      for (const hh of hourReadings) cands.push(((hh % 24) * 60 + m) % 1440)
      const filtered = period ? cands.filter((c) => inPeriod(c, period)) : cands
      for (const c of (filtered.length ? filtered : cands)) out.abs.add(c)
    }
  }
  // a bare duration phrase is not a clock time: "two hours" stays relative only
  if ((hasHourWord && !hasLocalClock && words[0] !== 'at' && nums.length === 1 && !period && lang !== 'sw') || hasMinWord) {
    if (lang === 'en' || lang === 'es') out.abs.clear()
  }
  if (lang === 'sw' && words[0] === 'masaa') out.abs.clear()
  return out.abs.size || out.rel.size ? out : null
}

export function timesMatch (a, b, langA, langB = langA) {
  const x = canonTime(a, langA); const y = canonTime(b, langB)
  if (!x || !y) return false
  for (const m of x.abs) if (y.abs.has(m)) return true
  for (const m of x.rel) if (y.rel.has(m)) return true
  return false
}
