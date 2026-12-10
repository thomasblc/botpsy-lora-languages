// Amazon MASSIVE 1.1: reading a locale, mapping intents to tools and slots to
// arguments, and the filters shared by the data builder and the checks.
// Mapping table and rules: docs/DATA.md.
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { RECIPE_DIR } from './format.mjs'

export const MASSIVE_DIR = `${RECIPE_DIR}/data/massive`
export const ARCHIVE = `${MASSIVE_DIR}/download/amazon-massive-dataset-1.1.tar.gz`
export const LOCALE_DIR = `${MASSIVE_DIR}/extracted/1.1/data`

// The three target locales of the benchmark (sw-KE now, am-ET and es-ES later).
export const TARGET_LOCALES = ['sw-KE', 'am-ET', 'es-ES']
export const LANG = { 'sw-KE': 'sw', 'am-ET': 'am', 'es-ES': 'es', 'en-US': 'en' }
export const LANG_NAME = { sw: 'Swahili', am: 'Amharic', es: 'Spanish', en: 'English' }

// intent -> tool. args: tool argument <- list of MASSIVE slot types (at most one of
// them may be present). ignore: slots that may appear but do not change the call.
// Any other slot drops the row.
export const MAPPING = {
  alarm_set: { tool: 'set_alarm', args: { time: ['time'], date: ['date'] }, required: ['time'] },
  weather_query: { tool: 'get_weather', args: { place: ['place_name'], date: ['date'] }, ignore: ['weather_descriptor'], minArgs: 1 },
  calendar_set: { tool: 'create_event', args: { title: ['event_name'], date: ['date'], time: ['time'] }, required: ['title'] },
  calendar_query: { tool: 'list_events', args: { date: ['date'], event: ['event_name'] }, minArgs: 1 },
  play_music: { tool: 'play_music', args: { artist: ['artist_name'], song: ['song_name'], genre: ['music_genre'] }, minArgs: 1 },
  play_radio: { tool: 'play_radio', args: { station: ['radio_name'] }, required: ['station'] },
  email_sendemail: { tool: 'send_email', args: { to: ['person', 'relation', 'email_address'] }, required: ['to'] },
  email_query: { tool: 'read_email', args: { sender: ['person', 'relation'] }, required: ['sender'] },
  datetime_query: { tool: 'get_time', args: { place: ['place_name', 'time_zone'] }, required: ['place'] },
  transport_query: { tool: 'get_route', args: { destination: ['place_name'], mode: ['transport_type'] }, required: ['destination'] },
  transport_traffic: { tool: 'get_route', args: { destination: ['place_name'], mode: ['transport_type'] }, required: ['destination'] },
  news_query: { tool: 'get_news', args: { topic: ['news_topic'] }, required: ['topic'] },
  qa_factoid: { tool: 'web_search', query: true },
  cooking_recipe: { tool: 'find_recipe', args: { dish: ['food_type'] }, required: ['dish'] },
  // requests that need no tool (held-out only)
  general_joke: { tool: null },
  general_greet: { tool: null },
  qa_maths: { tool: null }
}

// Extracts a locale file from the archive already on disk (no download).
export function localeFile (loc) {
  const p = `${LOCALE_DIR}/${loc}.jsonl`
  if (!existsSync(p)) {
    if (!existsSync(ARCHIVE)) throw new Error(`${p} missing and no archive at ${ARCHIVE} (see docs/DATA.md)`)
    mkdirSync(`${MASSIVE_DIR}/extracted`, { recursive: true })
    execFileSync('tar', ['-xzf', ARCHIVE, '-C', `${MASSIVE_DIR}/extracted`, `1.1/data/${loc}.jsonl`])
  }
  return p
}
export const readJsonl = (p) => readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
export const readLocale = (loc) => readJsonl(localeFile(loc))

export const normUtt = (s) => String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function slotsOf (annot) {
  const out = []
  for (const m of annot.matchAll(/\[([a-z_]+) : ([^\]]*)\]/g)) out.push({ type: m[1], value: m[2].trim() })
  return out
}

// The utterance with every slot value replaced by its type: "wake me at [time]".
export const template = (annot) => normUtt(annot.replace(/\[([a-z_]+) : [^\]]*\]/g, (_, t) => ` slot${t} `))

// Translated locales carry 3 judgments each; en-US is the source text and has none.
export const judgedCorrect = (r) => Array.isArray(r.judgments) && r.judgments.length > 0 &&
  r.judgments.every((j) => j.intent_score === 1 && j.slots_score === 1)
// en-US is the source text: it has no translation judgments, so the filter does not apply to it.
export const judgedOk = (r, loc) => loc === 'en-US' || judgedCorrect(r)

// MASSIVE row -> { tool, calls } or null when the row does not map cleanly.
export function toCall (r) {
  const m = MAPPING[r.intent]
  if (!m) return null
  if (m.tool === null) return { tool: 'no_tool', calls: [] }
  if (m.query) return { tool: m.tool, calls: [{ name: m.tool, arguments: { query: r.utt } }] }
  const slots = slotsOf(r.annot_utt)
  const used = new Set(Object.values(m.args).flat())
  const ignore = new Set(m.ignore || [])
  if (slots.some((s) => !used.has(s.type) && !ignore.has(s.type))) return null
  const args = {}
  for (const [argName, types] of Object.entries(m.args)) {
    const hits = slots.filter((s) => types.includes(s.type))
    if (hits.length > 1) return null // two candidate values: not fully determined
    if (hits.length === 1 && hits[0].value) args[argName] = hits[0].value
  }
  for (const k of m.required || []) if (!args[k]) return null
  if (Object.keys(args).length < (m.minArgs || 0)) return null
  return { tool: m.tool, calls: [{ name: m.tool, arguments: args }] }
}

const callKeys = (x) => x.calls.map((k) => `${k.name}(${Object.keys(k.arguments).sort().join(',')})`).join('+')

// The surviving evaluation pool of one locale and partition (test or dev):
// judged correct by all three MASSIVE judges, maps cleanly to one tool call (or to
// no tool), the utterance does not appear in the locale's own train split, and the
// en-US twin maps to the same tool with the same argument names.
// Returns Map id -> { r, c, en: { r, c } }.
export function evalPool (loc, partition, rows = readLocale(loc), enById = new Map(readLocale('en-US').map((r) => [r.id, r]))) {
  const trainUtts = new Set(rows.filter((r) => r.partition === 'train').map((r) => normUtt(r.utt)))
  const pool = new Map(); const drops = { notJudged: 0, unmapped: 0, seenInTrain: 0, enMismatch: 0 }
  for (const r of rows) {
    if (r.partition !== partition) continue
    if (!judgedOk(r, loc)) { drops.notJudged++; continue }
    const c = toCall(r)
    if (!c) { drops.unmapped++; continue }
    if (trainUtts.has(normUtt(r.utt))) { drops.seenInTrain++; continue }
    const e = enById.get(r.id)
    const ec = e && e.partition === partition ? toCall(e) : null
    if (!ec || ec.tool !== c.tool || callKeys(ec) !== callKeys(c)) { drops.enMismatch++; continue }
    pool.set(r.id, { r, c, en: { r: e, c: ec } })
  }
  return { pool, drops }
}
