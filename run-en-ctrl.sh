#!/usr/bin/env bash
# English control adapter: the same LoRA recipe as the language adapters, trained on en-US
# MASSIVE train rows only (28 per tool, 90/10 fit/val, context prompt, 2 epochs, batchSize =
# contextLength, microBatchSize 128, lr 1e-4 cosine with 5% warmup, rank 16, alpha 32), epoch
# picked on en-US dev with scripts/pick-epoch.mjs. It separates what an adapter learns about
# MASSIVE's request-to-tool conventions from what it learns about the language.
#
#   bash battery-guard.sh bash run-en-ctrl.sh smoke   data, checks, 32-row smoke train with gates
#   bash battery-guard.sh bash run-en-ctrl.sh full    train, epoch choice, held-out runs
#
# Held-out runs (label adapter-en-ctrl, context prompt, thinking off, each touched once):
#   results/v2/{sw-KE,am-ET,es-ES,en-US}/adapter-en-ctrl.json
set -euo pipefail
cd "$(dirname "$0")"
PHASE=${1:-smoke}
L=en-US
LOG=logs/v2/en-ctrl
OUT=results/v2/en-US
mkdir -p "$LOG" "$OUT/smoke"
STAMP=$(date +%Y-%m-%d-%H%M)
step () { echo; echo "== $(date +%H:%M:%S) $1"; }
memcheck () {
  local free; free=$(memory_pressure | awk '/free percentage/ {gsub("%","",$NF); print $NF}')
  echo "memory free: ${free}%"
  if [ "${free:-0}" -lt 25 ]; then echo "less than 25% memory free, stopping"; exit 1; fi
}

if [ "$PHASE" = smoke ]; then
  step "data and checks"
  node scripts/build-massive.mjs --locale $L > "$LOG/build.log"
  node scripts/check-overlap.mjs --locale $L | tee "$LOG/check-overlap.log"
  node scripts/test-score.mjs | tail -1
  node scripts/mask-check.mjs --locale $L > "$LOG/mask-check.log"; tail -1 "$LOG/mask-check.log"
  step "smoke train, 32 rows"
  memcheck
  node train.mjs --locale $L --smoke 32 > "$LOG/smoke-train-$STAMP.log" 2>&1
  REP=$(grep -o 'report: .*' "$LOG/smoke-train-$STAMP.log" | tail -1 | cut -d' ' -f2)
  ADP=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$REP','utf8')).adapter)")
  node -e "
    const r=JSON.parse(require('fs').readFileSync('$REP','utf8')); const p=r.rowLoss.perRow;
    const bad=!p.length||p.some(x=>!Number.isFinite(x)); const max=Math.max(...p);
    console.log('smoke $L: rows',p.length,'per-row loss',JSON.stringify(p),'max',max,'median',r.rowLoss.median,'last10Median',r.rowLoss.last10Median,'ctx',r.tokenLengths.contextLength,'trainWallS',r.trainWallS,'peakRssGB',r.peakRssGB);
    if(bad||max>3||r.rowLoss.last10Median>1){console.log('SMOKE GATE FAILED (loss)');process.exit(1)}"
  step "smoke adapter on 10 dev cases"
  memcheck
  node eval.mjs --locale $L --split dev --prompt context --think 0 --adapter "$ADP" --spread 10 --label smoke-adapter-dev10 --out "$OUT/smoke" > "$LOG/smoke-adapter-dev10.log" 2>&1
  node -e "
    const o=JSON.parse(require('fs').readFileSync('$OUT/smoke/smoke-adapter-dev10.json','utf8')); const s=o.summary;
    const calls=o.cases.filter(c=>c.calls.length>0).length;
    console.log('smoke adapter $L: parsed tool calls',calls,'of',o.cases.length,JSON.stringify(s.outcomes),'hitTokenCap',s.hitTokenCap,'median ms',s.medianLatencyMs);
    if(calls<8||s.hitTokenCap>0){console.log('SMOKE GATE FAILED (calls)');process.exit(1)}"
  echo "smoke gate passed $(date +%H:%M:%S)"
  exit 0
fi

step "LoRA training, en-US"
memcheck
node train.mjs --locale $L --epochs 2 > "$LOG/train-$STAMP.log" 2>&1
tail -4 "$LOG/train-$STAMP.log"
RUN=$(grep -o 'report: .*' "$LOG/train-$STAMP.log" | tail -1 | cut -d' ' -f2)
echo "training report: $RUN"

step "epoch choice on en-US dev"
for ep in $(node -e "console.log(Object.keys(JSON.parse(require('fs').readFileSync('$RUN','utf8')).epochAdapters||{}).join(' '))"); do
  A=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$RUN','utf8')).epochAdapters['$ep'])")
  memcheck
  node eval.mjs --locale $L --split dev --prompt context --think 0 --adapter "$A" --label "dev-ep$ep" --out "$OUT" > "$LOG/dev-ep$ep.log" 2>&1
  tail -1 "$LOG/dev-ep$ep.log"
done
ADAPTER=$(node scripts/pick-epoch.mjs --locale $L --train "$RUN")
echo "adapter: $ADAPTER"
echo "$ADAPTER" > "$LOG/ADAPTER"

step "held-out, English control adapter"
for LOC in sw-KE am-ET es-ES en-US; do
  if [ -f "results/v2/$LOC/adapter-en-ctrl.json" ]; then echo "results/v2/$LOC/adapter-en-ctrl.json exists, skipped"; continue; fi
  memcheck
  node eval.mjs --locale $LOC --split heldout --prompt context --think 0 --adapter "$ADAPTER" --label adapter-en-ctrl --out "results/v2/$LOC" > "$LOG/heldout-$LOC.log" 2>&1
  tail -1 "$LOG/heldout-$LOC.log"
done
echo "done $(date +%H:%M:%S)"
