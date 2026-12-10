// Night run, one locale at a time: where its data, results and logs live, and the names of its
// row sources. Swahili (sw-KE) is the default and keeps the paths of the first night run
// (data/night/, results/v2/night/, logs/v2/night/); every other locale gets its own folders
// (data/night-<locale>/, results/v2/night-<locale>/, logs/v2/night-<locale>/), so a second
// language never writes into the Swahili run.
//
// Locale: --locale <loc>, else the LOCALE environment variable, else sw-KE.
// --data-dir <dir> and --out-dir <dir> override the data and results folders (used to rebuild or
// re-check a locale into a scratch folder and compare it with the files on disk).
import { resolve } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { RECIPE_DIR } from './format.mjs'
import { arg } from './sys.mjs'

// No-tool replies for Amharic: short riddles written in English by the experimenter (who does not
// speak Amharic) and machine-translated into Amharic by scripts/translate-train.mjs; their
// back-translation is checked in results/v2/night-am-ET/DATA-NOTES.md. Riddles whose answer does
// not rest on a pun, so the translation keeps the point.
export const AM_REPLIES_EN = [
  'Riddle: my house has no door. Answer: an egg.',
  'Riddle: wherever I go, it follows me. Answer: my shadow.',
  'Riddle: the more it dries, the wetter it gets. Answer: a towel.',
  'Riddle: it goes up every year and never comes down. Answer: your age.'
]

export const NIGHT_LOCALES = {
  'sw-KE': { lang: 'sw', name: 'Swahili', dir: 'night' },
  'am-ET': { lang: 'am', name: 'Amharic', dir: 'night-am-ET', repliesEn: AM_REPLIES_EN }
}

export function nightLocale () {
  const locale = arg('locale', '') || process.env.LOCALE || 'sw-KE'
  const c = NIGHT_LOCALES[locale]
  if (!c) throw new Error(`night run locale must be one of ${Object.keys(NIGHT_LOCALES).join(', ')} (got ${locale})`)
  const data = arg('data-dir', '') ? resolve(arg('data-dir')) : `${RECIPE_DIR}/data/${c.dir}`
  const out = arg('out-dir', '') ? resolve(arg('out-dir')) : `${RECIPE_DIR}/results/v2/${c.dir}`
  return {
    locale,
    lang: c.lang,
    name: c.name,
    dir: c.dir,
    data,
    out,
    log: `${RECIPE_DIR}/logs/v2/${c.dir}`,
    // TranslatePsy-AfriSLM-0.8B cache, en -> <lang> (scripts/translate-train.mjs); always in the
    // locale's own data folder, also when --data-dir points elsewhere
    translated: `${RECIPE_DIR}/data/${c.dir}/translated`,
    cache: `${RECIPE_DIR}/data/${c.dir}/translated/en-${c.lang}-afrislm-0.8b-q8`,
    repliesEn: c.repliesEn || null,
    // row sources: <lang>-real, <lang>-synthetic, <lang>-no-tool, and en-real
    src: { real: `${c.lang}-real`, synthetic: `${c.lang}-synthetic`, noTool: `${c.lang}-no-tool`, en: 'en-real' }
  }
}

// Back-translations (<lang> -> en, TranslatePsy-AfriSLM-0.8B Q8_0) of the hand-check sample, for a
// language the experimenter does not read: scripts/backtranslate-night.mjs fills the cache.
export const backCacheFile = (NL) => `${NL.translated}/${NL.lang}-en-afrislm-0.8b-q8-back.jsonl`
export function readBackCache (NL) {
  const f = backCacheFile(NL)
  return new Map(existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((x) => [x.src, x.en]) : [])
}
const cell = (s) => String(s ?? '').replace(/\n/g, ' ').replace(/\|/g, '/')
// handcheck-sample.md for a language other than Swahili: the sample with its back-translation
export function handcheckMarkdown (NL, { selected, dropped, total, replies = [] }) {
  const back = readBackCache(NL)
  const b = (s) => (back.has(s) ? back.get(s) : '(not translated back yet)')
  const args = (a) => Object.entries(a).map(([k, v]) => `${k}: ${v}${k === 'query' ? '' : ` (back: ${b(v)})`}`).join('; ')
  return [`# Synthetic ${NL.name} rows: hand-check sample`, '',
    `20 selected rows (seeded sample of ${total}) and 10 dropped candidates. Source: en-US MASSIVE train rows, translated into ${NL.name} by TranslatePsy-AfriSLM-0.8B Q8_0. The experimenter does not read ${NL.name}: every ${NL.name} text, and every gold argument on its own, is translated back to English by the same model (scripts/backtranslate-night.mjs), and the back-translation is compared with the original English. A back-translation error can hide a good row or make a bad one look fine; the verdicts are in DATA-NOTES.md.`, '',
    `| # | MASSIVE id | Tool | English (MASSIVE) | ${NL.name} (machine) | Back to English (machine) | Gold arguments (back to English) |`, '|---|---|---|---|---|---|---|',
    ...selected.map((x) => `| ${x.n} | ${x.massive_id} | ${x.tool} | ${cell(x.en_annot_utt)} | ${cell(x.request)} | ${cell(b(x.request))} | ${cell(args(x.arguments))} |`), '',
    `| MASSIVE id | English | ${NL.name} (machine) | Back to English (machine) | Dropped because |`, '|---|---|---|---|---|',
    ...dropped.map((c) => `| ${c.massive_id} | ${cell(c.en)} | ${cell(c.request)} | ${cell(b(c.request))} | ${cell(c.reason)}${c.detail ? ` (value "${cell(c.detail.value)}", alone "${cell(c.detail.translated)}")` : ''} |`), '',
    ...(replies.length ? ['No-tool replies (English riddle by the experimenter, machine-translated, label set to እንቆቅልሽ by hand):', '',
      `| English (written) | ${NL.name} (machine) | Back to English (machine) |`, '|---|---|---|',
      ...replies.map((r) => `| ${cell(r.en)} | ${cell(r.text)} | ${cell(b(r.text))} |`), ''] : [])]
    .join('\n')
}
