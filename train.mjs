// LoRA fine-tune of BotPsy-0.8B on one locale's MASSIVE training rows, with the QVAC
// SDK finetune() API, on this machine.
//
// Usage: node train.mjs [--locale sw-KE] [--epochs 2] [--lr 1e-4] [--rank 16] [--ctx auto]
//        node train.mjs --smoke 16   (smoke test: first 16 train rows, 3 validation rows,
//                                     1 epoch, adapter written as adapters/smoke-*.gguf)
//
// Data: data/<locale>/train_fit.jsonl (90% of train), validation loss on
// data/<locale>/val.jsonl (the other 10%). Neither the dev split nor the held-out set is
// read here. A checkpoint is saved at the end of every epoch (--ckpt overrides) and
// copied to adapters/...-ep<N>.gguf, so the epoch can be chosen on the dev split.
// Output: adapters/botpsy-<lang>-v2-<stamp>.gguf and results/v2/<locale>/train-<stamp>.json.
//
// Night run options (2026-12-09): --data <dir> reads <dir>/train_fit.jsonl and <dir>/val.jsonl
// instead of data/<locale>/; --name <tag> names the adapter botpsy-<tag>-<stamp>.gguf;
// --results <dir> writes the training report there. Defaults are unchanged.
import { loadModel, completion, finetune, unloadModel, subscribeServerLogs } from '@qvac/sdk'
import { readFileSync, existsSync, mkdirSync, renameSync, writeFileSync, appendFileSync, statSync, copyFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { RECIPE_DIR } from './lib/format.mjs'
import { MODEL_PATH, arg, log, memorySampler } from './lib/sys.mjs'

const LOCALE = arg('locale', 'sw-KE')
const LANG = LOCALE.split('-')[0]
const SMOKE = Number(arg('smoke', '0'))
const EPOCHS = Number(arg('epochs', SMOKE ? '1' : '2'))
const LR = Number(arg('lr', '1e-4'))
const RANK = Number(arg('rank', '16'))
const CKPT_ARG = arg('ckpt', 'epoch')
const CTX_ARG = arg('ctx', 'auto')
const SCHED = arg('sched', 'cosine')
// --batch row (default): batchSize = contextLength, so the optimizer takes ONE step per
// row with the gradient accumulated over its 128-token micro-batches. With the addon
// default (batchSize 128) it takes one AdamW step per 128-token chunk: 12 steps per
// row, 11 of them on chunks with no assistant token, and the LR schedule (counted in
// rows) runs out 12 times too early. That setting made the first full run diverge.
const BATCH = arg('batch', 'row')
// checked before the model loads: a typo in --ctx should not cost the load and a full row measure
if (CTX_ARG !== 'auto' && !(Number.isInteger(Number(CTX_ARG)) && Number(CTX_ARG) > 0 && Number(CTX_ARG) % 128 === 0)) throw new Error(`--ctx must be auto or a positive multiple of 128, got ${CTX_ARG}`)

const now = new Date()
const pad = (n) => String(n).padStart(2, '0')
const DATE = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const STAMP = `${DATE}-${pad(now.getHours())}${pad(now.getMinutes())}`
const RUN_DIR = `${RECIPE_DIR}/runs/${STAMP}${SMOKE ? '-smoke' : ''}`
const DATA_DIR = arg('data', '') ? resolve(arg('data')) : `${RECIPE_DIR}/data/${LOCALE}`
const NAME = arg('name', `${LANG}-v2`)
let TRAIN = `${DATA_DIR}/train_fit.jsonl`
let VAL = `${DATA_DIR}/val.jsonl`
const RESULTS = arg('results', '') ? resolve(arg('results')) : `${RECIPE_DIR}/results/v2/${LOCALE}`
const SERVER_LOG = `${RECIPE_DIR}/logs/train-server-${STAMP}${SMOKE ? '-smoke' : ''}.log`
mkdirSync(`${RUN_DIR}/checkpoints`, { recursive: true })
mkdirSync(`${RECIPE_DIR}/adapters`, { recursive: true })
mkdirSync(`${RECIPE_DIR}/logs`, { recursive: true })
mkdirSync(RESULTS, { recursive: true })

const readJsonl = (p) => readFileSync(p, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
if (SMOKE) {
  writeFileSync(`${RUN_DIR}/smoke-train.jsonl`, readJsonl(TRAIN).slice(0, SMOKE).map((r) => JSON.stringify(r)).join('\n') + '\n')
  writeFileSync(`${RUN_DIR}/smoke-val.jsonl`, readJsonl(VAL).slice(0, 3).map((r) => JSON.stringify(r)).join('\n') + '\n')
  TRAIN = `${RUN_DIR}/smoke-train.jsonl`; VAL = `${RUN_DIR}/smoke-val.jsonl`
}
const trainRows = readJsonl(TRAIN)
const valRows = readJsonl(VAL)

// Engine logs: keep them all in a file, and watch the dataset lines.
const dataset = { loaded: [], skipped: 0, lines: [] }
const stopLogs = subscribeServerLogs((l) => {
  const msg = String(l.message)
  appendFileSync(SERVER_LOG, `${l.level} ${l.namespace}: ${msg}\n`)
  const loaded = msg.match(/Loaded (\d+) conversations/)
  if (loaded) dataset.loaded.push(Number(loaded[1]))
  if (/Skipping conversation/.test(msg)) dataset.skipped++
  if (/dataset|conversation|sequenceLength|samples=/i.test(msg)) dataset.lines.push(msg.trim().slice(0, 300))
})

// rows carry a "source" key in the night data (sw-real, sw-synthetic, en-real, sw-no-tool)
const countBy = (rows) => rows.reduce((m, r) => { const k = r.source || 'unlabelled'; m[k] = (m[k] || 0) + 1; return m }, {})
const mem = memorySampler()
const report = {
  locale: LOCALE, model: MODEL_PATH, startedAt: now.toISOString(), trainFile: TRAIN, valFile: VAL,
  trainRowsInFile: trainRows.length, valRowsInFile: valRows.length, options: null, tokenLengths: null,
  rowsBySource: { train: countBy(trainRows), val: countBy(valRows) },
  ticks: [], result: null
}
let modelId
let exitCode = 0
const t0 = Date.now()
try {
  modelId = await loadModel({ modelSrc: MODEL_PATH, modelType: 'llamacpp-completion', modelConfig: { ctxSize: 4096, reasoningBudget: 0, device: 'gpu' } })
  log(`model loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`)

  // Token length of EVERY train and val row, measured with the model's own tokenizer and
  // template: rows longer than contextLength are skipped silently by the engine. Measuring
  // only the longest rows by character count picked the wrong rows in Amharic (Ge'ez
  // script tokenizes very unevenly): it saw 450 tokens when the real maximum was 584, chose
  // contextLength 512 and would have dropped rows. Costs a few minutes on 4,000 rows.
  const all = [...trainRows, ...valRows]
  let maxTokens = 0
  const counts = []
  const tMeasure = Date.now()
  for (const [i, r] of all.entries()) {
    const run = completion({ modelId, history: r.messages, stream: true, kvCache: false, generationParams: { temperature: 0, predict: 1, reasoningBudget: 0 } })
    for await (const _ of run.events) { /* drain */ }
    const f = await run.final
    // promptTokens is at least the engine's count for the row (an upper bound, a token or two over).
    const n = f.stats?.promptTokens
    if (!Number.isFinite(n) || n <= 0) throw new Error(`no token count for row ${r.id ?? i}`)
    counts.push(n)
    maxTokens = Math.max(maxTokens, n)
    if ((i + 1) % 1000 === 0) log(`measured ${i + 1}/${all.length} rows, longest so far ${maxTokens} tokens`)
  }
  const contextLength = CTX_ARG === 'auto' ? Math.ceil((maxTokens + 32) / 128) * 128 : Number(CTX_ARG)
  const tooLong = counts.filter((n) => n >= contextLength).length
  report.tokenLengths = { rowsMeasured: counts.length, longestRowTokensUpperBound: maxTokens, contextLength, rowsAtOrOverContext: tooLong, measureSeconds: Math.round((Date.now() - tMeasure) / 1000) }
  log(`all ${counts.length} rows measured in ${report.tokenLengths.measureSeconds} s: longest at most ${maxTokens} tokens -> contextLength ${contextLength} (${contextLength / 128} steps of 128 tokens per row)`)
  if (tooLong) throw new Error(`contextLength ${contextLength} is not longer than ${tooLong} rows (longest ${maxTokens} tokens): they would be skipped`)

  // checkpoint at the end of each epoch: one epoch = rows x (contextLength / 128) steps
  const CKPT = CKPT_ARG === 'epoch' ? trainRows.length * (contextLength / 128) : Number(CKPT_ARG)
  const batchOpts = BATCH === 'row' ? { batchSize: contextLength, microBatchSize: 128 } : BATCH === 'default' ? {} : { batchSize: Number(BATCH), microBatchSize: 128 }
  const options = {
    ...batchOpts,
    trainDatasetDir: TRAIN,
    validation: { type: 'dataset', path: VAL },
    outputParametersDir: RUN_DIR,
    numberOfEpochs: EPOCHS,
    learningRate: LR,
    lrScheduler: SCHED,
    ...(SCHED === 'constant' ? {} : { lrMin: 1e-6, warmupRatio: 0.05, warmupRatioSet: true }),
    contextLength,
    assistantLossOnly: true,
    loraModules: 'attn_q,attn_k,attn_v,attn_o,ffn_gate,ffn_up,ffn_down',
    loraRank: RANK,
    loraAlpha: RANK * 2,
    loraSeed: 42,
    checkpointSaveSteps: CKPT,
    checkpointSaveDir: `${RUN_DIR}/checkpoints`
  }
  report.options = options
  log(`finetune: ${trainRows.length} train rows, ${valRows.length} validation rows, ${EPOCHS} epochs, lr ${LR} (${SCHED}), rank ${RANK}, batch ${BATCH === 'row' ? contextLength + ' tokens (one step per row)' : BATCH}, checkpoint every ${CKPT} steps`)

  const tTrain = Date.now()
  let lastTick = Date.now()
  const watchdog = setInterval(() => {
    const idle = (Date.now() - lastTick) / 1000
    if (idle > 600) log(`WARNING: no progress for ${Math.round(idle)} s (known trap: a hang right after a checkpoint save; rerun with --ckpt 100000)`)
  }, 60000)
  const handle = finetune({ modelId, options })
  const progress = (async () => {
    let n = 0
    for await (const tick of handle.progressStream) {
      lastTick = Date.now(); n++
      // SDK 0.26 progress keys are camelCase (the snake_case names are deprecated)
      const row = { t: Math.round((Date.now() - tTrain) / 1000), train: tick.isTrain, epoch: tick.currentEpoch + 1, step: tick.globalSteps, batch: tick.currentBatch, of: tick.totalBatches, loss: tick.loss, etaS: Math.round((tick.etaMs || 0) / 1000) }
      report.ticks.push(row)
      if (n === 1 || (row.train && n % 50 === 0) || row.batch === row.of) {
        log(`${row.train ? 'train' : 'val  '} epoch ${row.epoch} step ${row.step} batch ${row.batch}/${row.of} loss ${tick.loss?.toFixed?.(4)} eta ${Math.round(row.etaS / 60)} min`)
      }
    }
  })()
  const result = await handle.result
  await progress
  clearInterval(watchdog)
  report.result = result
  report.trainWallS = Math.round((Date.now() - tTrain) / 1000)
  log(`finetune result: ${JSON.stringify(result).slice(0, 400)}`)
  log(`training wall time ${(report.trainWallS / 60).toFixed(1)} min`)

  const produced = `${RUN_DIR}/trained-lora-adapter.gguf`
  if (result?.status === 'COMPLETED' && existsSync(produced)) {
    const base = `${RECIPE_DIR}/adapters/${SMOKE ? 'smoke-' : ''}botpsy-${NAME}-${STAMP}`
    const dest = `${base}.gguf`
    renameSync(produced, dest)
    report.adapter = dest
    report.adapterMB = Number((statSync(dest).size / 1048576).toFixed(1))
    log(`adapter: ${dest} (${report.adapterMB} MB)`)
    // per-epoch checkpoints (LoRA weights in model.gguf) for the epoch choice on dev
    const ckDir = `${RUN_DIR}/checkpoints`
    const perEpoch = report.options.checkpointSaveSteps
    report.epochAdapters = {}
    for (const d of existsSync(ckDir) ? readdirSync(ckDir).filter((x) => /^checkpoint_step_\d+$/.test(x)).sort() : []) {
      const step = Number(d.split('_').at(-1))
      const ep = step / perEpoch
      if (!Number.isInteger(ep) || !existsSync(`${ckDir}/${d}/model.gguf`)) continue
      const p = `${base}-ep${ep}.gguf`
      copyFileSync(`${ckDir}/${d}/model.gguf`, p)
      report.epochAdapters[ep] = p
      log(`epoch ${ep} checkpoint: ${p}`)
    }
  } else {
    exitCode = 1
    log(`no adapter produced (status ${result?.status})`)
  }
} catch (e) {
  exitCode = 1
  report.error = String(e?.stack || e)
  log('ERROR', report.error)
} finally {
  if (modelId) await unloadModel({ modelId, clearStorage: false }).catch(() => {})
  stopLogs()
  const m = mem.stop()
  report.totalWallS = Math.round((Date.now() - t0) / 1000)
  report.peakRssGB = Number(m.peakRssGB.toFixed(2))
  report.peakSwapAddedGB = Number(m.peakSwapAddedGB.toFixed(2))
  const trainTicks = report.ticks.filter((t) => t.train)
  const stepsPerRow = report.tokenLengths ? report.tokenLengths.contextLength / 128 : null
  const perEpoch = trainTicks.length ? trainTicks[0].of : null
  report.dataset = {
    conversationsLoaded: dataset.loaded,
    conversationsSkippedTooLong: dataset.skipped,
    trainRowsUsedFromBatches: perEpoch && stepsPerRow ? perEpoch / stepsPerRow : null,
    engineLines: dataset.lines.slice(0, 40)
  }
  // The progress loss is a running mean over the epoch's 128-token chunks; recover each
  // chunk's loss and sum the chunks of one row, to see the per-row trajectory.
  const rowLoss = []
  if (stepsPerRow) {
    for (let e = 1; e <= EPOCHS; e++) {
      const ts = trainTicks.filter((t) => t.epoch === e)
      let prev = 0; let acc = 0
      for (const t of ts) {
        const m = t.loss ?? 0
        acc += t.batch * m - (t.batch - 1) * prev; prev = m
        if (t.batch % stepsPerRow === 0) { rowLoss.push(Number(acc.toFixed(4))); acc = 0 }
      }
    }
  }
  const med = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null }
  report.rowLoss = { perRow: rowLoss, first10: rowLoss.slice(0, 10), median: med(rowLoss), max: rowLoss.length ? Math.max(...rowLoss) : null, last10Median: med(rowLoss.slice(-10)) }
  const epochEnd = (e, train) => report.ticks.filter((t) => t.epoch === e && t.train === train && t.loss != null).at(-1)?.loss
  report.lossByEpoch = Array.from({ length: EPOCHS }, (_, i) => ({ epoch: i + 1, train: epochEnd(i + 1, true) ?? null, val: epochEnd(i + 1, false) ?? null }))
  report.finishedAt = new Date().toISOString()
  writeFileSync(`${RESULTS}/${SMOKE ? 'smoke-' : ''}train-${STAMP}.json`, JSON.stringify(report, null, 2))
  log(`per-row loss: first 10 ${JSON.stringify(report.rowLoss.first10)}, median ${report.rowLoss.median}, max ${report.rowLoss.max}, median of last 10 ${report.rowLoss.last10Median}`)
  log(`rows used: loaded ${JSON.stringify(dataset.loaded)}, skipped as too long ${dataset.skipped}, from batch count ${report.dataset.trainRowsUsedFromBatches}`)
  log(`peak memory (process tree) ${report.peakRssGB} GB, swap added ${report.peakSwapAddedGB} GB, total wall ${(report.totalWallS / 60).toFixed(1)} min`)
  log(`report: ${RESULTS.replace(RECIPE_DIR + '/', '')}/${SMOKE ? 'smoke-' : ''}train-${STAMP}.json`)
  if (report.adapter) console.log(`ADAPTER=${report.adapter}`)
  process.exit(exitCode)
}
