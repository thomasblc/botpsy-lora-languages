// Time and day expressions in Swahili and English, used by the data builder.
//
// Swahili clock: hours are counted from 6 am and 6 pm ("saa moja asubuhi" is
// 07:00, "saa moja usiku" is 19:00), so the Swahili hour is (h + 6) mod 12.
// The tool argument is always 24-hour HH:MM.

const SW_NUM = ['', 'moja', 'mbili', 'tatu', 'nne', 'tano', 'sita', 'saba', 'nane', 'tisa', 'kumi', 'kumi na moja', 'kumi na mbili']

function period (h) {
  if (h >= 4 && h <= 5) return 'alfajiri'
  if (h >= 6 && h <= 11) return 'asubuhi'
  if (h >= 12 && h <= 15) return 'mchana'
  if (h >= 16 && h <= 18) return 'jioni'
  return 'usiku'
}
const swHour = (h) => SW_NUM[((h + 6) % 12) || 12]

// "07:30" -> "saa moja na nusu asubuhi"
export function swTimeWords (hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  if (m === 45) return `saa ${swHour((h + 1) % 24)} kasoro robo ${period((h + 1) % 24)}`
  const mins = m === 0 ? '' : m === 30 ? ' na nusu' : m === 15 ? ' na robo' : ` na dakika ${m}`
  return `saa ${swHour(h)}${mins} ${period(h)}`
}

// "07:30" -> "7:30am", "19:00" -> "7pm" (how code-switched speech writes it)
export function enTimeShort (hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  const h12 = (h % 12) || 12
  return `${h12}${m ? ':' + String(m).padStart(2, '0') : ''}${h < 12 ? 'am' : 'pm'}`
}

// "07:30" -> "7:30 am"
export function enTime (hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  const h12 = (h % 12) || 12
  return `${h12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`
}

export const SW_DAY = {
  today: 'leo', tomorrow: 'kesho', monday: 'Jumatatu', tuesday: 'Jumanne', wednesday: 'Jumatano',
  thursday: 'Alhamisi', friday: 'Ijumaa', saturday: 'Jumamosi', sunday: 'Jumapili'
}
// "siku ya Jumatatu" for weekdays, "leo" / "kesho" as is
export const swDayPhrase = (d) => (d === 'today' || d === 'tomorrow') ? SW_DAY[d] : `siku ya ${SW_DAY[d]}`
// "ya leo", "ya Jumatatu" (possessive, "the schedule of ...")
export const swDayOf = (d) => `ya ${SW_DAY[d]}`
