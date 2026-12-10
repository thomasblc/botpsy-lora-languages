#!/usr/bin/env bash
# v2 protocol for one locale, one model loaded at a time, each step unloads before the next.
#   data and checks -> train (2 epochs, one optimizer step per row, checkpoint each epoch)
#   -> epoch choice on MASSIVE dev -> held-out once per configuration -> comparison
# Configurations on the shared held-out (data/heldout/<locale>.jsonl):
#   base-off       base, default prompt, thinking off
#   base-think     base, default prompt, thinking on (budget 512, up to 2048 tokens)
#   base-ctx       base, context prompt (prompt-only control), thinking off
#   adapter-off    adapter, context prompt, thinking off
#   adapter-think  adapter, context prompt, thinking on
#   adapter-off-en adapter on the en-US twins (regression check)
# Shared once for all locales (skipped when present): en-US base-off and base-ctx.
#
# Usage: bash run-v2.sh sw-KE            (smoke test first: see README)
#        TRAIN_ARGS="--ctx 1536" bash run-v2.sh sw-KE   (extra train.mjs flags)
#        ADAPTER_RUN=results/v2/sw-KE/train-<stamp>.json bash run-v2.sh sw-KE   (skip training)
set -euo pipefail
cd "$(dirname "$0")"
LOCALE=${1:-sw-KE}
OUT=results/v2/$LOCALE
LOG=logs/v2/$LOCALE
mkdir -p "$OUT" "$LOG" results/v2/en-US
STAMP=$(date +%Y-%m-%d-%H%M)
step () { echo; echo "== $(date +%H:%M:%S) $1"; }
memcheck () {
  local free; free=$(memory_pressure | awk '/free percentage/ {gsub("%","",$NF); print $NF}')
  echo "memory free: ${free}%"
  if [ "${free:-0}" -lt 25 ]; then echo "less than 25% memory free, stopping"; exit 1; fi
}
ev () { # label locale split prompt think [adapter] [out]
  local label=$1 loc=$2 split=$3 prompt=$4 think=$5 adapter=${6:-} out=${7:-$OUT}
  if [ "$split" = heldout ] && [ -f "$out/$label.json" ]; then echo "$out/$label.json exists, skipped (held-out touched once)"; return; fi
  memcheck
  node eval.mjs --locale "$loc" --split "$split" --prompt "$prompt" --think "$think" ${adapter:+--adapter "$adapter"} --label "$label" --out "$out" > "$LOG/$label.log" 2>&1
  tail -1 "$LOG/$label.log"
}

step "data and checks"
node scripts/build-massive.mjs --locale "$LOCALE" > "$LOG/build.log"
node scripts/check-overlap.mjs --locale "$LOCALE" | tee "$LOG/check-overlap.log"
node scripts/test-score.mjs | tail -1
node scripts/mask-check.mjs --locale "$LOCALE" > "$LOG/mask-check.log"; tail -1 "$LOG/mask-check.log"

if [ -z "${ADAPTER_RUN:-}" ]; then
  step "LoRA training"
  memcheck
  node train.mjs --locale "$LOCALE" --epochs 2 ${TRAIN_ARGS:-} > "$LOG/train-$STAMP.log" 2>&1
  tail -4 "$LOG/train-$STAMP.log"
  ADAPTER_RUN=$(grep -o 'report: .*' "$LOG/train-$STAMP.log" | tail -1 | cut -d' ' -f2)
fi
echo "training report: $ADAPTER_RUN"

step "epoch choice on dev"
for ep in $(node -e "console.log(Object.keys(JSON.parse(require('fs').readFileSync('$ADAPTER_RUN','utf8')).epochAdapters||{}).join(' '))"); do
  A=$(node -e "console.log(JSON.parse(require('fs').readFileSync('$ADAPTER_RUN','utf8')).epochAdapters['$ep'])")
  ev "dev-ep$ep" "$LOCALE" dev context 0 "$A"
done
ADAPTER=$(node scripts/pick-epoch.mjs --locale "$LOCALE" --train "$ADAPTER_RUN")
echo "adapter: $ADAPTER"

step "held-out, base"
ev base-off "$LOCALE" heldout default 0
ev base-ctx "$LOCALE" heldout context 0
ev base-think "$LOCALE" heldout default 512
step "held-out, adapter"
ev adapter-off "$LOCALE" heldout context 0 "$ADAPTER"
ev adapter-think "$LOCALE" heldout context 512 "$ADAPTER"
step "English twins"
ev adapter-off-en en-US heldout context 0 "$ADAPTER"
ev base-off en-US heldout default 0 "" results/v2/en-US
ev base-ctx en-US heldout context 0 "" results/v2/en-US

step "comparison"
node scripts/compare.mjs --locale "$LOCALE" > "$LOG/compare.log"; head -20 "$LOG/compare.log"
node scripts/disagreements.mjs --locale "$LOCALE"
echo "done $(date +%H:%M:%S)"
