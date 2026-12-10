#!/usr/bin/env bash
# Pause or resume a run started under battery-guard.sh.
#   bash pause.sh pause    freeze the run (SIGSTOP on the whole process tree, memory kept, no CPU/GPU)
#   bash pause.sh run      resume it
#   bash pause.sh status   show the control file and the guard's last lines
# Default control file: logs/v2/night/control (the Swahili night run), or logs/v2/night-am-ET/control
# when LOCALE=am-ET is set. Another one: bash pause.sh pause <file | dir | locale>, for example
#   bash pause.sh pause am-ET                     (logs/v2/night-am-ET/control)
#   bash pause.sh status logs/v2/night-am-ET      (a folder: its control file)
#   bash pause.sh run logs/v2/night/control       (a control file)
cd "$(dirname "$0")"
case "${2:-${LOCALE:-sw-KE}}" in
  sw-KE) CTL=logs/v2/night/control;;
  am-ET) CTL=logs/v2/night-am-ET/control;;
  *) if [ -d "$2" ]; then CTL=${2%/}/control; else CTL=$2; fi;;
esac
case "${1:-status}" in
  pause|run) [ -f "$CTL" ] || { echo "no $CTL: is a guarded run going?"; exit 1; }
             echo "$1" > "$CTL"; echo "$CTL = $1 (the guard acts within 5 s)";;
  status)    echo "$CTL = $(cat "$CTL" 2>/dev/null || echo missing)"
             grep '\[guard\]' "$(dirname "$CTL")/battery.log" 2>/dev/null | tail -3;;
  *) echo "usage: bash pause.sh [pause|run|status] [control file | folder | sw-KE | am-ET]"; exit 2;;
esac
