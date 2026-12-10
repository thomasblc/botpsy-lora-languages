#!/usr/bin/env bash
# Night run (2026-12-09): one Swahili adapter for BotPsy-0.8B trained on far more Swahili, with no
# translator at inference. The translator (TranslatePsy-AfriSLM-0.8B) is used only offline, to
# make synthetic training rows. Compact prompt (tools written in the prompt text) for training
# and evaluation. One model loaded at a time; memory checked before each load.
#
#   bash battery-guard.sh bash run-night.sh smoke   data, checks, 32-row smoke train + gates (about 5 min)
#   bash battery-guard.sh bash run-night.sh full    data (reused if prepared), checks, training,
#                                                    epoch choice on sw-KE dev, held-out runs,
#                                                    comparison in results/v2/<dir>/COMPARE.md
#                                                    (about 6 h for sw-KE, 7.5 h for am-ET on an Apple Silicon laptop)
#
# Data (scripts/build-night.mjs, BUILD_ARGS): every real sw-KE train row that passes the filters,
# synthetic Swahili from en-US train rows (translated once, cached in data/night/translated/),
# 20% real en-US rows, 40 joke requests with a riddle reply; rows over MAX_TOKENS tokens dropped
# (scripts/cap-night.mjs).
# Training: train.mjs, same recipe as v2 (one optimizer step per row, lr 1e-4 cosine, rank 16,
# 2 epochs, checkpoint each epoch), contextLength auto (512 for sw-KE, 640 for am-ET).
# Held-out runs, new labels only, each refused if its result exists (results/v2/night/):
#   base-compact       base BotPsy, Swahili, compact prompt (prompt-only control for this prompt)
#   night-adapter      night adapter, Swahili, also scored on the en-US twin gold and either gold
#   night-adapter-en   night adapter on the en-US twins
#   base-compact-en    base BotPsy on the en-US twins, compact prompt
# Re-running after a crash: TRAIN_RUN=results/v2/night/train-<stamp>.json skips training.
# Full log: logs/v2/night/run-<phase>-<stamp>.log
#
# Other locale (lib/night.mjs): LOCALE=am-ET bash run-night.sh smoke|full, or
# bash run-night.sh smoke|full --locale am-ET. Swahili (sw-KE) is the default and keeps its paths;
# Amharic reads and writes only data/night-am-ET/, results/v2/night-am-ET/ and logs/v2/night-am-ET/
# (control file and battery log too: BATTERY_LOG=logs/v2/night-am-ET/battery.log), with the same
# recipe, and checks against data/heldout/am-ET.jsonl and data/am-ET/dev.jsonl. The base model on
# the English twins (base-compact-en) is the same configuration for both languages: the Amharic
# run reads the Swahili file instead of touching the held-out again.
set -euo pipefail
cd "$(dirname "$0")"
PHASE=smoke
LOCALE=${LOCALE:-sw-KE}
while [ $# -gt 0 ]; do
  case "$1" in
    --locale) LOCALE=$2; shift 2;;
    smoke|full) PHASE=$1; shift;;
    *) echo "usage: [LOCALE=sw-KE|am-ET] bash run-night.sh [smoke|full] [--locale sw-KE|am-ET]"; exit 2;;
  esac
done
case "$LOCALE" in
  sw-KE) LG=sw; DIR=night;        DEF_BUILD="--sw-target 400 --en-share 0.2 --no-tool 40"; DEF_MAX=480;;
  am-ET) LG=am; DIR=night-am-ET;  DEF_BUILD="--target 400 --en-share 0.2 --no-tool 40";    DEF_MAX=608;;
  *) echo "LOCALE must be sw-KE or am-ET (got $LOCALE)"; exit 2;;
esac
export LOCALE
BUILD_ARGS=${BUILD_ARGS:-$DEF_BUILD}
EPOCHS=${EPOCHS:-2}
MAX_TOKENS=${MAX_TOKENS:-$DEF_MAX}   # rows longer than this are dropped (scripts/cap-night.mjs): contextLength 512 for sw-KE (480), 640 for am-ET (608), as in the published runs
TRAIN_ARGS=${TRAIN_ARGS:-}
DATA=data/$DIR
LOG=logs/v2/$DIR
OUT=results/v2/$DIR
L="--locale $LOCALE"
mkdir -p "$LOG" "$OUT/smoke"
STAMP=$(date +%Y-%m-%d-%H%M)
exec > >(tee -a "$LOG/run-$PHASE-$STAMP.log") 2>&1
step () { echo; echo "== $(date +%H:%M:%S) $1"; }
memcheck () {
  local free; free=$(memory_pressure | awk '/free percentage/ {gsub("%","",$NF); print $NF}')
  echo "memory free: ${free}%"
  if [ "${free:-0}" -lt 25 ]; then echo "less than 25% memory free, stopping"; exit 1; fi
}
ev () { # label locale split adapter [extra args...]
  local label=$1 loc=$2 split=$3 adapter=$4; shift 4
  if [ "$split" = heldout ] && [ -f "$OUT/$label.json" ]; then echo "$OUT/$label.json exists, skipped (held-out touched once)"; return; fi
  memcheck
  node eval.mjs --locale "$loc" --split "$split" --prompt compact --think 0 ${adapter:+--adapter "$adapter"} --label "$label" --out "$OUT" "$@" > "$LOG/$label.log" 2>&1
  tail -1 "$LOG/$label.log"
}
echo "run-night.sh $PHASE ($LOCALE), $(date), battery: $(pmset -g batt | grep -o '[0-9]*%.*present' | head -1)"

step "data"
memcheck
# the translation cache of the published runs is in $DATA/translated/: reused as it is, so a rerun needs
# no TranslatePsy model; RETRANSLATE=1 runs scripts/translate-train.mjs (it only fills what is missing)
if [ -f "$DATA/translated/en-$LG-afrislm-0.8b-q8.meta.json" ] && [ -z "${RETRANSLATE:-}" ]; then
  echo "translation cache found in $DATA/translated/, reused"
else
  node scripts/translate-train.mjs $L >> "$LOG/translate-train.log" 2>&1; tail -1 "$LOG/translate-train.log"
fi
# the prepared rows are reused only if they carry the current compact prompt
fresh () { node --input-type=module -e "
  import { readFileSync } from 'node:fs'; import { systemText } from './lib/format.mjs'
  const r = JSON.parse(readFileSync('$DATA/train_fit.jsonl', 'utf8').split('\\n')[0])
  const t = JSON.parse(readFileSync('$DATA/row-tokens.json', 'utf8'))
  process.exit(r.messages[0].content === systemText({ prompt: 'compact' }) && t.maxTokens === $MAX_TOKENS && !t.refused ? 0 : 1)" 2>/dev/null; }
# (and only if they were capped at the current MAX_TOKENS: MAX_TOKENS=608 rebuilds for contextLength 640)
if [ "$PHASE" = full ] && [ -f $DATA/train_fit.jsonl ] && [ -f $DATA/val.jsonl ] && [ -f $DATA/row-tokens.json ] && fresh; then
  echo "reusing the prepared $DATA/ (built with: node scripts/build-night.mjs $L $BUILD_ARGS)"
else
  node scripts/build-night.mjs $L $BUILD_ARGS > "$LOG/build.log" 2>&1
  memcheck
  node scripts/cap-night.mjs $L --max-tokens "$MAX_TOKENS" > "$LOG/cap.log" 2>&1 || { tail -5 "$LOG/cap.log"; exit 1; }
  tail -1 "$LOG/cap.log"
fi
node -e "const s=JSON.parse(require('fs').readFileSync('$OUT/build-stats.json','utf8')); console.log('fit', s.fit.rows, JSON.stringify(s.fit.bySource), 'val', s.val.rows, '| synthetic survival', s.synthetic.survivalPct + '%', '(' + s.synthetic.survived + '/' + s.synthetic.translated + ')')"
step "checks"
node scripts/check-overlap-night.mjs $L | tee "$LOG/check-overlap.log"
node scripts/test-score.mjs | tail -1
[ "$LG" = am ] && node scripts/test-align-am.mjs | tail -1
node scripts/mask-check.mjs --file $DATA/train_fit.jsonl > "$LOG/mask-check.log"; tail -1 "$LOG/mask-check.log"
memcheck
node scripts/format-check.mjs --prompt compact > "$LOG/format-check-compact.log" 2>&1 || { tail -15 "$LOG/format-check-compact.log"; echo "format check FAILED"; exit 1; }
tail -1 "$LOG/format-check-compact.log"

if [ "$PHASE" = smoke ]; then
  step "smoke train, 32 rows"
  memcheck
  node scripts/prompt-tokens.mjs $L > "$LOG/prompt-tokens.log" 2>&1
  node -e "const t=JSON.parse(require('fs').readFileSync('$OUT/prompt-tokens.json','utf8')); console.log('system prompt tokens: context', t.systemTokens.context, 'compact', t.systemTokens.compact, '| median row: context', t.rowTokens.context.median, 'compact', t.rowTokens.compact.median)"
  memcheck
  node train.mjs --locale $LOCALE --data $DATA --name $LG-night --results "$OUT" --smoke 32 > "$LOG/smoke-train-$STAMP.log" 2>&1
  REP=$(grep -o 'report: .*' "$LOG/smoke-train-$STAMP.log" | tail -1 | cut -d' ' -f2)
  ADP=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$REP','utf8')).adapter)")
  # gate: finite loss everywhere; tool rows (a short, predictable call) at most 3, median of the
  # last 10 at most 1; joke rows (free text, first seen) only finite and below 20
  node -e "
    const r=JSON.parse(require('fs').readFileSync('$REP','utf8')); const p=r.rowLoss.perRow;
    const rows=require('fs').readFileSync('$DATA/train_fit.jsonl','utf8').trim().split('\n').slice(0,p.length).map(JSON.parse);
    const tool=p.filter((x,i)=>rows[i].source!=='$LG-no-tool'); const joke=p.filter((x,i)=>rows[i].source==='$LG-no-tool');
    const t=r.ticks.filter(x=>x.train); const sps=(t.at(-1).t-t[0].t)/(t.length-1);
    console.log('smoke: rows',p.length,'tool rows: max',Math.max(...tool),'median',r.rowLoss.median,'| joke rows',JSON.stringify(joke),'| last10Median',r.rowLoss.last10Median,'| ctx',r.tokenLengths.contextLength,'| s per 128-token step',sps.toFixed(3),'| trainWallS',r.trainWallS,'| peakRssGB',r.peakRssGB);
    if(!p.length||p.some(x=>!Number.isFinite(x))||Math.max(...tool)>3||r.rowLoss.last10Median>1||joke.some(x=>x>20)){console.log('SMOKE GATE FAILED (loss)');process.exit(1)}"
  step "smoke adapter on 10 dev cases"
  memcheck
  node eval.mjs --locale $LOCALE --split dev --prompt compact --think 0 --adapter "$ADP" --spread 10 --label smoke-adapter-dev10 --out "$OUT/smoke" > "$LOG/smoke-adapter-dev10.log" 2>&1
  node -e "
    const o=JSON.parse(require('fs').readFileSync('$OUT/smoke/smoke-adapter-dev10.json','utf8')); const s=o.summary;
    const calls=o.cases.filter(c=>c.calls.length>0).length;
    console.log('smoke adapter: parsed tool calls',calls,'of',o.cases.length,JSON.stringify(s.outcomes),'hitTokenCap',s.hitTokenCap,'median ms',s.medianLatencyMs);
    if(calls<8||s.hitTokenCap>0){console.log('SMOKE GATE FAILED (calls)');process.exit(1)}"
  echo "smoke gate passed $(date +%H:%M:%S)"
  exit 0
fi

if [ -z "${TRAIN_RUN:-}" ]; then
  step "LoRA training ($EPOCHS epochs)"
  memcheck
  node train.mjs --locale $LOCALE --data $DATA --name $LG-night --results "$OUT" --epochs "$EPOCHS" $TRAIN_ARGS > "$LOG/train-$STAMP.log" 2>&1 || { tail -20 "$LOG/train-$STAMP.log"; echo "training FAILED"; exit 1; }
  tail -6 "$LOG/train-$STAMP.log"
  TRAIN_RUN=$(grep -o 'report: .*' "$LOG/train-$STAMP.log" | tail -1 | cut -d' ' -f2)
fi
echo "training report: $TRAIN_RUN"

step "epoch choice on $LOCALE dev (compact prompt)"
for ep in $(node -e "console.log(Object.keys(JSON.parse(require('fs').readFileSync('$TRAIN_RUN','utf8')).epochAdapters||{}).join(' '))"); do
  A=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$TRAIN_RUN','utf8')).epochAdapters['$ep'])")
  ev "dev-ep$ep" $LOCALE dev "$A"
done
ADAPTER=$(node scripts/pick-epoch.mjs --locale $LOCALE --train "$TRAIN_RUN" --dir "$OUT")
echo "adapter: $ADAPTER"
echo "$ADAPTER" > "$LOG/ADAPTER"

step "held-out (each configuration once)"
ev base-compact $LOCALE heldout ""
ev night-adapter $LOCALE heldout "$ADAPTER" --gold-both
ev night-adapter-en en-US heldout "$ADAPTER"
# base model, English twins, compact prompt: one configuration for both languages, run once
if [ "$LOCALE" = sw-KE ] || [ ! -f results/v2/night/base-compact-en.json ]; then ev base-compact-en en-US heldout ""
else echo "base-compact-en: same configuration as results/v2/night/base-compact-en.json, reused (held-out touched once)"; fi

step "comparison and docs"
node scripts/compare-night.mjs $L > "$LOG/compare.log"; sed -n '1,40p' "$OUT/COMPARE.md"
cat "$OUT/SECTION.md"
echo "done $(date +%H:%M:%S)"
