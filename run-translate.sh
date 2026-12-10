#!/usr/bin/env bash
# Translate-first pipeline on the shared held-out (no training): each request is translated to
# English once (scripts/translate.mjs, cached in data/translated/), then BotPsy-0.8B answers the
# English text with the context prompt, thinking off. One model loaded at a time: all
# translations first, then BotPsy.
#   sw-KE, am-ET: TranslatePsy-AfriSLM-0.8B Q8_0 (primary) and 2B Q8_0
#   es-ES:        Bergamot es->en
# Configurations (results/v2/<locale>/translate-<translator>-<config>.json, plus -srcgold and
# -either, see eval.mjs):
#   base-ctx        base BotPsy, context prompt, thinking off
#   adapter-en-ctrl BotPsy + the English control adapter (needs EN_CTRL_ADAPTER, see run-en-ctrl.sh)
# A held-out result that exists is never rerun.
#
# Usage: bash battery-guard.sh bash run-translate.sh base
#        EN_CTRL_ADAPTER=adapters/<file>.gguf bash battery-guard.sh bash run-translate.sh ctrl
set -euo pipefail
cd "$(dirname "$0")"
WHAT=${1:-base}
LOG=logs/v2/translate
mkdir -p "$LOG"
memcheck () {
  local free; free=$(memory_pressure | awk '/free percentage/ {gsub("%","",$NF); print $NF}')
  echo "memory free: ${free}%"
  if [ "${free:-0}" -lt 25 ]; then echo "less than 25% memory free, stopping"; exit 1; fi
}
PAIRS="sw-KE:afrislm-0.8b-q8 am-ET:afrislm-0.8b-q8 es-ES:bergamot sw-KE:afrislm-2b-q8 am-ET:afrislm-2b-q8"

echo "== $(date +%H:%M:%S) translations (cached, runs once)"
for P in $PAIRS; do
  L=${P%%:*}; T=${P##*:}
  memcheck
  node scripts/translate.mjs --locale "$L" --translator "$T" >> "$LOG/translate-$L-$T.log" 2>&1
  tail -1 "$LOG/translate-$L-$T.log"
done

echo "== $(date +%H:%M:%S) BotPsy on the English translations ($WHAT)"
for P in $PAIRS; do
  L=${P%%:*}; T=${P##*:}
  if [ "$WHAT" = ctrl ]; then
    [ -n "${EN_CTRL_ADAPTER:-}" ] || { echo "EN_CTRL_ADAPTER not set"; exit 1; }
    LABEL="translate-$T-adapter-en-ctrl"; ADP=(--adapter "$EN_CTRL_ADAPTER")
  else
    LABEL="translate-$T-base-ctx"; ADP=()
  fi
  if [ -f "results/v2/$L/$LABEL.json" ]; then echo "results/v2/$L/$LABEL.json exists, skipped"; continue; fi
  memcheck
  node eval.mjs --locale "$L" --split heldout --prompt context --think 0 ${ADP[@]+"${ADP[@]}"} \
    --requests-file "data/translated/$L-$T.jsonl" --label "$LABEL" --out "results/v2/$L" > "$LOG/$L-$LABEL.log" 2>&1
  tail -3 "$LOG/$L-$LABEL.log"
done
echo "done $(date +%H:%M:%S)"
