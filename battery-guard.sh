#!/usr/bin/env bash
# Generic battery guard for long runs on this laptop (it can drain even on its 70 W charger).
#
#   bash battery-guard.sh <command...>
#
#  - before starting: waits until the battery is at least BATTERY_MIN_START percent (default 50),
#    checking every 2 min
#  - while the command runs: logs the battery every minute to BATTERY_LOG
#    (default logs/v2/battery.log; logs/v2/night-am-ET/battery.log when LOCALE=am-ET); below BATTERY_PAUSE percent (default 15), whatever pmset says,
#    pauses the command and every descendant process (node and the SDK's worker processes) with
#    SIGSTOP, and resumes them with SIGCONT at BATTERY_RESUME percent (default 40)
#  - pause on demand: write "pause" into CONTROL_FILE (default: control next to BATTERY_LOG, so
#    logs/v2/night/control for the night run), write "run" to resume; checked every 5 s.
#    Shortcut: bash pause.sh [pause|run|status] [control file]
#    A battery pause and a manual pause add up: the run resumes only when neither holds.
#  - exits with the command's exit code
# The command runs in the foreground of this script's process tree, so stopping this script
# with Ctrl-C stops the command too.
set -uo pipefail
cd "$(dirname "$0")"
MIN_START=${BATTERY_MIN_START:-50}
PAUSE_AT=${BATTERY_PAUSE:-15}
RESUME_AT=${BATTERY_RESUME:-40}
# LOCALE=am-ET without BATTERY_LOG: the Amharic night run's folder, so pause.sh am-ET finds the control file
if [ -z "${BATTERY_LOG:-}" ] && [ "${LOCALE:-}" = am-ET ]; then BATTERY_LOG=logs/v2/night-am-ET/battery.log; fi
BLOG=${BATTERY_LOG:-logs/v2/battery.log}
mkdir -p "$(dirname "$BLOG")"
CTL=${CONTROL_FILE:-$(dirname "$BLOG")/control}
echo run > "$CTL"
[ $# -gt 0 ] || { echo "usage: bash battery-guard.sh <command...>"; exit 2; }

pct () { pmset -g batt | grep -o '[0-9]*%' | head -1 | tr -d '%'; }
state () { pmset -g batt | grep -o 'discharging\|charging\|charged\|AC attached\|finishing charge' | head -1; }
note () { echo "$(date +%H:%M:%S) [guard] $*" | tee -a "$BLOG" >&2; }
# every descendant of a pid, depth first
descendants () { local c; for c in $(pgrep -P "$1"); do echo "$c"; descendants "$c"; done; }

until [ "$(pct)" -ge "$MIN_START" ]; do
  note "waiting for charge before '$*': $(pct)% $(state), need ${MIN_START}%"
  sleep 120
done
note "start '$*' at $(pct)% $(state)"

"$@" &
CMD=$!
PAUSED=0
LOW=0
LAST=0
note "pause with: echo pause > $CTL   resume with: echo run > $CTL"
while kill -0 "$CMD" 2>/dev/null; do
  NOW=$(date +%s)
  if [ $((NOW - LAST)) -ge 60 ]; then
    LAST=$NOW
    B=$(pct); S=$(state)
    echo "$(date +%H:%M) ${B}% ${S} paused=$PAUSED low=$LOW cmd=$*" >> "$BLOG"
    # not gated on "discharging": on the 70 W charger the battery drains while pmset says "charging" (2026-12-09)
    if [ $LOW = 0 ] && [ "$B" -lt "$PAUSE_AT" ]; then LOW=1; note "battery low: ${B}% ${S}";
    elif [ $LOW = 1 ] && [ "$B" -ge "$RESUME_AT" ]; then LOW=0; note "battery back: ${B}% ${S}"; fi
  fi
  WANT=$LOW
  [ "$(tr -d '[:space:]' < "$CTL" 2>/dev/null)" = pause ] && WANT=1
  if [ $PAUSED = 0 ] && [ $WANT = 1 ]; then
    PIDS="$CMD $(descendants "$CMD")"
    kill -STOP $PIDS 2>/dev/null; PAUSED=1
    note "PAUSED (SIGSTOP $(echo $PIDS)) at $(pct)% $(state), battery low=$LOW"
  elif [ $PAUSED = 1 ] && [ $WANT = 0 ]; then
    PIDS="$CMD $(descendants "$CMD")"
    kill -CONT $PIDS 2>/dev/null; PAUSED=0
    note "RESUMED (SIGCONT $(echo $PIDS)) at $(pct)% $(state)"
  fi
  sleep 5
done
wait "$CMD"; RC=$?
note "end '$*' exit $RC at $(pct)% $(state)"
exit $RC
