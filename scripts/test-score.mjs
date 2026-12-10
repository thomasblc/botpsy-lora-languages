// Offline tests for lib/score.mjs and lib/canon.mjs (no model). Usage: node scripts/test-score.mjs
import assert from 'node:assert/strict'
import { scoreCase, normText, scoreSemantic, argMatch, wilson, mcnemar } from '../lib/score.mjs'
import { canonTime, canonTokens, numbersToDigits } from '../lib/canon.mjs'

const C = (name, args) => ({ name, arguments: args })
let n = 0
const t = (label, fn) => { fn(); n++; console.log('ok', label) }

t('normalisation', () => {
  assert.equal(normText('  "Salama  Radio." '), 'salama radio')
})
t('exact verbatim match', () => {
  assert.equal(scoreCase([C('set_alarm', { time: 'saa mbili asubuhi' })], [C('set_alarm', { time: 'Saa mbili asubuhi.' })]).correct, true)
})
t('converted value fails strict (verbatim span expected)', () => {
  assert.equal(scoreCase([C('set_alarm', { time: 'saa mbili asubuhi' })], [C('set_alarm', { time: '08:00' })]).correct, false)
})
t('missing argument fails', () => {
  assert.equal(scoreCase([C('create_event', { title: 'mkutano', date: 'kesho' })], [C('create_event', { title: 'mkutano' })]).correct, false)
})
t('extra argument fails strict, passes lenient', () => {
  const e = [C('get_weather', { place: 'new jersey' })]; const p = [C('get_weather', { place: 'new jersey', date: 'leo' })]
  assert.equal(scoreCase(e, p).correct, false)
  assert.equal(scoreCase(e, p, { lenient: true }).correct, true)
})
t('empty extra argument is ignored', () => {
  assert.equal(scoreCase([C('get_weather', { place: 'mombasa' })], [C('get_weather', { place: 'mombasa', date: '' })]).correct, true)
})
t('lenient containment', () => {
  const e = [C('list_events', { event: 'mkutano' })]; const p = [C('list_events', { event: 'mkutano wangu' })]
  assert.equal(scoreCase(e, p).correct, false)
  assert.equal(scoreCase(e, p, { lenient: true }).correct, true)
})
t('web_search scored on name only', () => {
  assert.equal(scoreCase([C('web_search', { query: 'nani ndiye waziri mkuu' })], [C('web_search', { query: 'waziri mkuu kenya' })]).correct, true)
})
t('wrong tool fails', () => {
  const r = scoreCase([C('get_time', { place: 'nairobi' })], [C('get_weather', { place: 'nairobi' })])
  assert.equal(r.correct, false); assert.equal(r.toolNamesCorrect, false)
})
t('extra call fails', () => {
  assert.equal(scoreCase([C('play_radio', { station: 'kiss f m' })], [C('play_radio', { station: 'kiss f m' }), C('play_music', { genre: 'x' })]).correct, false)
})
t('no-tool cases', () => {
  assert.equal(scoreCase([], []).correct, true)
  assert.equal(scoreCase([], [C('web_search', { query: 'x' })]).correct, false)
})

// ---------- canonicalisers ----------
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const abs = (v, l) => [...(canonTime(v, l)?.abs || [])].map(hm).sort()
const rel = (v, l) => [...(canonTime(v, l)?.rel || [])].sort((a, b) => a - b)
const tok = (v, l, a) => canonTokens(v, l, a).join(' ')
t('times: English 12h, 24h, spoken hundreds, durations', () => {
  assert.deepEqual(abs('seven am', 'en'), ['07:00'])
  assert.deepEqual(abs('five p. m.', 'en'), ['17:00'])
  assert.deepEqual(abs('five hundred and thirty am', 'en'), ['05:30'])
  assert.deepEqual(abs('three', 'en'), ['03:00', '15:00'])
  assert.deepEqual(abs('07:00', 'en'), ['07:00'])
  assert.deepEqual(abs('7pm', 'en'), ['19:00'])
  assert.deepEqual(rel('half an hour', 'en'), [30])
  assert.deepEqual(rel('two hours', 'en'), [120])
  assert.deepEqual(abs('two hours', 'en'), [])
})
t('times: Swahili clock counts from 6 am', () => {
  assert.deepEqual(abs('saa moja asubuhi', 'sw'), ['07:00'])
  assert.deepEqual(abs('saa kumi na moja jioni', 'sw'), ['17:00'])
  assert.deepEqual(abs('saa nane alasiri', 'sw'), ['14:00'])
  assert.deepEqual(abs('saa nne mchana', 'sw'), ['10:00'])
  assert.deepEqual(abs('saa kumi na mbili na nusu', 'sw'), ['06:30', '18:30'])
  assert.deepEqual(abs('saa tano kasoro robo asubuhi', 'sw'), ['10:45'])
  assert.deepEqual(rel('nusu saa', 'sw'), [30])
  assert.deepEqual(rel('masaa mawili', 'sw'), [120])
  assert.ok(abs('saa 2 asubuhi', 'sw').includes('08:00')) // digits: both readings kept
})
t('times: Amharic (western with ኤ.ኤም./ፒ.ኤም., Ethiopian clock kept otherwise)', () => {
  assert.deepEqual(abs('በሰባት ኤ. ኤም.', 'am'), ['07:00'])
  assert.deepEqual(abs('ስድስት ሰዓት ከሰላሳ ኤ.ኤም.', 'am'), ['06:30'])
  assert.deepEqual(abs('አምስት ሰዓት ፒ.ኤም.', 'am'), ['17:00'])
  assert.deepEqual(abs('ከጠዋቱ 2 ሰዓት', 'am'), ['02:00', '08:00'])
  assert.ok(abs('በአስራ አንድ ሰዓት', 'am').includes('11:00'))
  assert.deepEqual(rel('ከግማሽ ሰዓት', 'am'), [30])
  assert.deepEqual(rel('ሠላሳ ደቂቃ', 'am'), [30])
})
t('times: Spanish', () => {
  assert.deepEqual(abs('siete de la mañana', 'es'), ['07:00'])
  assert.deepEqual(abs('seis y media de la mañana', 'es'), ['06:30'])
  assert.deepEqual(abs('cinco de la tarde', 'es'), ['17:00'])
  assert.deepEqual(abs('diez a. m.', 'es'), ['10:00'])
  assert.deepEqual(abs('las ocho menos cuarto', 'es'), ['07:45', '19:45'])
  assert.deepEqual(rel('media hora', 'es'), [30])
  assert.deepEqual(rel('treinta minutos', 'es'), [30])
})
t('number words', () => {
  assert.equal(tok('one hundred and six point nine', 'en', 'station'), '1069')
  assert.equal(tok('mia moja na sita nukta tisa', 'sw', 'station'), '1069')
  assert.equal(tok('ciento seis punto nueve', 'es', 'station'), '1069')
  assert.equal(tok('አንድ መቶ አንድ ነጥብ ዘጠኝ', 'am', 'station'), '1019')
  assert.equal(tok('93.7 FM', 'en', 'station'), tok('nine hundred and thirty seven f. m.', 'en', 'station'))
  assert.equal(tok('mia tisa na thelathini na saba f.m.', 'sw', 'station'), '937 fm')
  assert.equal(tok('ዘጠኝ መቶ ሠላሳ ሰባት ኤፍ.ኤም', 'am', 'station'), '937 fm')
  assert.equal(numbersToDigits(['six', 'thirty'], 'en').join(' '), '6 30')
})
t('dates, weekdays, today and tomorrow per language', () => {
  for (const [v, l] of [['tomorrow', 'en'], ['kesho', 'sw'], ['wa kesho', 'sw'], ['ነገ', 'am'], ['ለነገው', 'am'], ['mañana', 'es']]) assert.equal(tok(v, l, 'date'), 'tomorrow')
  for (const [v, l] of [["today's", 'en'], ['ya leo', 'sw'], ['የዛሬው', 'am'], ['de hoy', 'es']]) assert.equal(tok(v, l, 'date'), 'today')
  for (const [v, l] of [['wednesday', 'en'], ['jumatano', 'sw'], ['ረቡዕ', 'am'], ['እሮብ', 'am'], ['miércoles', 'es']]) assert.equal(tok(v, l, 'date'), 'wednesday')
  assert.equal(tok('juni tarehe kumi na tatu', 'sw', 'date'), 'june 13')
  assert.equal(tok('ሰኔ አስራ ሶስት', 'am', 'date'), 'june 13')
  assert.equal(tok('hii wikendi', 'sw', 'date'), 'weekend')
  assert.equal(tok('este fin de semana', 'es', 'date'), 'weekend')
  assert.equal(tok('ቀጣይ ሳምንት', 'am', 'date'), 'next week')
})
t('possessives, articles, punctuation, accents, emails', () => {
  assert.equal(tok('mama yangu', 'sw', 'to'), 'mom')
  assert.equal(tok('my mom', 'en', 'to'), 'mom')
  assert.equal(tok('ለአለቃዬ', 'am', 'to'), 'boss')
  assert.equal(tok("bob smith's", 'en', 'to'), 'bob smith')
  assert.equal(tok('¿Benalmádena, Málaga?', 'es', 'place'), 'benalmadena malaga')
  assert.equal(tok('ባህር ዳር።', 'am', 'place'), tok('ባህር ዳር', 'am', 'place'))
  assert.equal(tok('jose arroba gmail punto com', 'es', 'to'), 'jose@gmail.com')
  assert.equal(tok('joseph@gmail.com', 'en', 'to'), tok('joseph at gmail dot com', 'en', 'to'))
  assert.equal(tok('pacific standard time', 'en', 'place'), 'pacific')
})
t('argument matching', () => {
  assert.ok(argMatch('time', 'saa mbili asubuhi', '08:00', 'sw'))
  assert.ok(argMatch('time', 'saa mbili asubuhi', '8:00 AM', 'sw'))
  assert.ok(!argMatch('time', 'saa mbili asubuhi', '2:00 AM', 'sw'))
  assert.ok(argMatch('date', 'kesho', 'tomorrow', 'sw'))
  assert.ok(argMatch('date', 'machi ishirini na tano', '2026-03-25', 'sw'))
  assert.ok(argMatch('date', 'jumanne', 'next tuesday', 'sw'))
  assert.ok(!argMatch('date', 'wiki ijayo', 'wiki hii', 'sw'))
  assert.ok(argMatch('place', 'pasifiki', 'Pasifiki Standard Time', 'sw'))
  assert.ok(argMatch('title', 'mkutano', 'mkutano wa timu', 'sw'))
  assert.ok(!argMatch('title', 'mkutano wa bodi ya wakurugenzi', 'bodi', 'sw'))
  assert.ok(!argMatch('topic', 'kufungwa kwa serikali', 'serikali', 'sw'))
  assert.ok(argMatch('dish', 'keki', 'kuunda keki', 'sw'))
  assert.ok(!argMatch('place', 'los angels', 'niambie wakati wa sasa huko los angels', 'sw'))
  assert.ok(!argMatch('date', 'wiki hii', 'wiki hii ya wiki hii ya wiki hewa ya', 'sw'))
  assert.ok(argMatch('to', 'mfanyikazi wa kampuni', 'mfanyikazi wa kampuni yangu', 'sw'))
  assert.ok(argMatch('to', 'johns', 'john', 'en'))
  assert.ok(!argMatch('to', 'juma', 'asha', 'sw'))
})
const SC = (exp, calls, extra = {}) => scoreSemantic({ massive_id: '0', lang: 'sw', request: 'weka kengele saa mbili asubuhi kesho', expected_calls: exp, ...extra }, { calls, content: extra.content || '' }, { adjudication: extra.adj || {} })
t('semantic: extra argument passes only if the user said it', () => {
  assert.equal(SC([C('set_alarm', { time: 'saa mbili asubuhi' })], [C('set_alarm', { time: '08:00', date: 'kesho' })]).correct, true)
  assert.equal(SC([C('set_alarm', { time: 'saa mbili asubuhi' })], [C('set_alarm', { time: '08:00', date: 'jumatatu' })]).correct, false)
  assert.equal(SC([C('send_email', { to: 'mama' })], [C('send_email', { to: 'mama', body: 'nitachelewa' })]).correct, true)
  // a request word dropped into another slot fails
  assert.equal(SC([C('set_alarm', { time: 'saa mbili asubuhi' })], [C('set_alarm', { time: '08:00', title: 'weka' })]).correct, false)
})
t('semantic: adjudicated alternative tool', () => {
  const adj = { 0: { acceptable_calls: [{ name: 'web_search', nameOnly: true }] } }
  const r = SC([C('get_news', { topic: 'magari' })], [C('web_search', { query: 'magari' })], { adj })
  assert.equal(r.correct, true); assert.equal(r.viaAlternative, true)
  assert.equal(SC([C('get_news', { topic: 'magari' })], [C('web_search', { query: 'magari' })]).correct, false)
})
t('outcomes: clarifying question, no call, wrong tool, call when none', () => {
  assert.equal(SC([C('set_alarm', { time: 'saa mbili' })], [], { content: 'What time should I set it for?' }).outcome, 'clarify')
  assert.equal(SC([C('set_alarm', { time: 'saa mbili' })], [], { content: 'Sorry.' }).outcome, 'no_call')
  assert.equal(SC([C('set_alarm', { time: 'saa mbili' })], [C('create_event', { title: 'x' })]).outcome, 'wrong_tool')
  assert.equal(SC([C('set_alarm', { time: 'saa mbili' })], [C('set_alarm', { time: 'saa tatu' })]).outcome, 'wrong_args')
  assert.equal(SC([], [C('web_search', { query: 'x' })]).outcome, 'call_when_none')
})
t('statistics: Wilson interval and exact McNemar', () => {
  assert.deepEqual(wilson(13, 100), [7.8, 21])
  assert.ok(Math.abs(mcnemar(10, 2) - 0.0386) < 1e-3)
  assert.equal(mcnemar(0, 0), 1)
})
console.log(`${n} tests passed`)
