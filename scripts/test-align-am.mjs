// Offline tests for lib/align-am.mjs (Amharic value alignment of the synthetic night rows).
// Usage: node scripts/test-align-am.mjs
import assert from 'node:assert/strict'
import { findSpanAm, widenTimeAm } from '../lib/align-am.mjs'
import { nameSimilarity } from '../lib/romanize-am.mjs'

let n = 0
const t = (label, fn) => { fn(); n++; console.log('ok', label) }
const span = (s, v) => { const m = findSpanAm(s, v); return m ? s.slice(m.start, m.end) : null }
const time = (s, v) => { const m = findSpanAm(s, v); return m ? s.slice(...Object.values(widenTimeAm(s, m)).slice(0, 2)) : null }

t('exact words', () => assert.equal(span('የአሪጂት ሲንግ ዘፈን አጫውት', 'ዘፈን'), 'ዘፈን'))
t('glued preposition, whole word kept', () => assert.equal(span('በሞስኮ ያለውን ሰዓት ንገረኝ', 'ሞስኮ'), 'በሞስኮ'))
t('prefix on a two-word value', () => assert.equal(span('የአሪጂት ሲንግ ዘፈን በድጋሚ ማዳመጥ እፈልጋለሁ', 'አሪጂት ሲንግ'), 'የአሪጂት ሲንግ'))
t('homophone letters folded (ሥ = ስ)', () => assert.equal(span('ለአስራ ሁለት ሰዓት ማንቂያ ያዘጋጁ', 'አሥራ ሁለት'), 'ለአስራ ሁለት'))
t('object ending', () => assert.equal(span('ኢትዮጵያን ዜና ንገረኝ', 'ኢትዮጵያ'), 'ኢትዮጵያን'))
t('plural ending', () => assert.equal(span('የቴክኖሎጂ ዜናዎችን ንገረኝ', 'ዜና'), 'ዜናዎችን'))
t('fused definite ending on a sixth-order consonant (ቤት -> ቤቱ)', () => assert.equal(span('ቤቱ የት ነው', 'ቤት'), 'ቤቱ'))
t('two prefixes', () => assert.equal(span('ከየቢሮው ደውል', 'ቢሮ'), 'ከየቢሮው'))
t('demonstrative after a prefix (ይህ -> የዚህ)', () => assert.equal(span('የዚህ ሳምንት የአየር ሁኔታ', 'ይህ ሳምንት'), 'የዚህ ሳምንት'))
t('middle words exact: no match when a word inside differs', () => assert.equal(span('ከአሁን ጀምሮ ለሁለት ሰዓታት', 'ከአሁን ሁለት ሰዓት'), null))
t('translated name differs: no match', () => assert.equal(span('ደደብ ፓንክ ይጫወቱ', 'ሞኝ ፓንክ'), null))
t('no colloquial እ prefix (እንግዳ is not ንግድ)', () => assert.equal(span('እንግዳ መጣ', 'ንግድ'), null))
t('one-syllable value does not match the start of a longer word', () => assert.equal(span('ዝናብ ይዘንባል', 'ዝ'), null))
t('suffix limited to known endings', () => assert.equal(span('ስብሰባተኞች መጡ', 'ስብሰባ'), null))
t('bare form of an inflected value', () => assert.equal(findSpanAm('ሞስኮ ውስጥ ሰዓት', 'በሞስኮ').form, 'bare'))
t('value of two words written as one in the sentence', () => assert.equal(span('ስፖርትኔትን ለሆኪ ይክፈቱ', 'ስፖርት ኔት'), 'ስፖርትኔትን'))
t('Latin value inside the sentence', () => assert.equal(span('ለ john@gmail.com ኢሜይል ላክ', 'john@gmail.com'), 'john@gmail.com'))
t('time: period word before and hour word after', () => assert.equal(time('አርብ ከጠዋቱ ዘጠኝ ሰዓት ላይ ቀስቅሰኝ', 'ዘጠኝ'), 'ከጠዋቱ ዘጠኝ ሰዓት'))
t('time: afternoon in two words', () => assert.equal(time('ከሰዓት በኋላ ሶስት ሰዓት ማንቂያ', 'ሶስት ሰዓት'), 'ከሰዓት በኋላ ሶስት ሰዓት'))
t('time: am written out', () => assert.equal(time('በሰባት ኤ. ኤም. ቀስቅሰኝ', 'ሰባት'), 'በሰባት ኤ. ኤም'))
t('respelled names kept', () => { for (const [g, e] of [['ካሪ ጆቤ', 'kari jobe'], ['ኮልድፕሌይ', 'coldplay'], ['አሊስ', 'alice'], ['ቻርሎት', 'charlotte'], ['ጆርጅ ሚካኤል', 'george michael']]) assert.ok(nameSimilarity(g, e) >= 0.6, e) })
t('translated names dropped', () => { for (const [g, e] of [['ልዑል', 'prince'], ['እውነተኛ ፍቅር', 'true love'], ['ሞኝ ፓንክ', 'daft punk'], ['ቀይ ኤፍ ኤም', 'red f. m.']]) assert.ok(nameSimilarity(g, e) < 0.6, e) })
t('station numbers translated as number words are fine, extra words are not', () => {
  assert.equal(nameSimilarity('ዘጠኝ መቶ ሰባ አምስት ፍ. ሜ.', 'nine hundred and seventy five f. m.'), 1)
  assert.ok(nameSimilarity('ዘጠና ስምንት ሰባት ሴንቲ ግሬድ', 'ninety eight point seven') < 0.6)
})
console.log(`${n} tests passed`)
