// Night run, hand check of a language the experimenter does not read (Amharic): translates the hand-check
// sample written by scripts/build-night.mjs (results/v2/<dir>/handcheck-sample.json: 20 selected
// synthetic rows, 10 dropped candidates, the no-tool replies) back to English with
// TranslatePsy-AfriSLM-0.8B Q8_0 through the SDK's translate() (<lang> -> en, the model and settings
// of scripts/translate-train.mjs), then rewrites results/v2/<dir>/handcheck-sample.md with a
// back-translation column. Every gold argument is also translated back on its own.
// A back-translation is a second pass through the same small model: an error there can hide a
// good row or make a bad one look fine, so DATA-NOTES.md reads it as evidence, not proof.
// Cache (a text already translated back is never translated again):
//   data/<dir>/translated/<lang>-en-afrislm-0.8b-q8-back.jsonl   { src, en, ms }
// Usage: node scripts/backtranslate-night.mjs --locale am-ET
import { loadModel, translate, unloadModel } from '@qvac/sdk'
import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { log, memorySampler } from '../lib/sys.mjs'
import { nightLocale, backCacheFile, readBackCache, handcheckMarkdown } from '../lib/night.mjs'

const NL = nightLocale()
if (NL.lang === 'sw') { console.error('the Swahili hand check was done on the Swahili text itself (results/v2/night/DATA-NOTES.md)'); process.exit(2) }
const MODEL = { name: 'TranslatePsy-AfriSLM-0.8B Q8_0', src: process.env.TRANSLATEPSY_GGUF || `${homedir()}/.qvac/models/8571bdd28c51f74d_TranslatePsy-AfriSLM-0.8B-Q8_0-imat.gguf` }
if (!existsSync(MODEL.src)) throw new Error(`model not found: ${MODEL.src}`)
const sampleFile = `${NL.out}/handcheck-sample.json`
if (!existsSync(sampleFile)) throw new Error(`${sampleFile} missing: run node scripts/build-night.mjs --locale ${NL.locale} first`)
const sample = JSON.parse(readFileSync(sampleFile, 'utf8'))
const texts = [...new Set([
  ...sample.selected.flatMap((x) => [x.request, ...Object.entries(x.arguments).filter(([k]) => k !== 'query').map(([, v]) => v)]),
  ...sample.dropped.map((x) => x.request),
  ...(sample.replies || []).map((r) => r.text)
])]
const cache = readBackCache(NL)
const todo = texts.filter((t) => !cache.has(t))
log(`${NL.locale} hand-check sample: ${texts.length} texts, ${cache.size} cached, ${todo.length} to translate back`)
let modelId; let err = null
const mem = memorySampler()
if (todo.length) {
  try {
    modelId = await loadModel({ modelSrc: MODEL.src, modelType: 'llamacpp-completion', modelConfig: { ctxSize: 2048, device: 'gpu', reasoningBudget: 0 } })
    for (const t of todo) {
      const t0 = performance.now()
      const r = translate({ modelId, text: t, from: NL.lang, to: 'en', modelType: 'llamacpp-completion', stream: false })
      const en = String(await r.text).trim()
      appendFileSync(backCacheFile(NL), JSON.stringify({ src: t, en, ms: Math.round(performance.now() - t0) }) + '\n')
      log(`${t}  ->  ${en}`)
    }
  } catch (e) {
    err = String(e?.stack || e); log('ERROR', err)
  } finally {
    if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  }
}
const m = mem.stop()
writeFileSync(`${NL.out}/handcheck-sample.md`, handcheckMarkdown(NL, sample))
log(`handcheck-sample.md rewritten with back-translations; peak ${m.peakRssGB.toFixed(2)} GB`)
process.exit(err ? 1 : 0)
