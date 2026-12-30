#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
export WMS_EDGE_DATA="$root/data"
exec 9>"$WMS_EDGE_DATA/supervisor.lock"
flock -n 9 || exit 0
delay=2
child=''
stop() {
  if [[ -n "$child" ]]; then kill "$child" 2>/dev/null || true; fi
  exit 0
}
trap stop INT TERM
while true; do
  if [[ -f "$WMS_EDGE_DATA/server.log" ]] && (( $(wc -c < "$WMS_EDGE_DATA/server.log") > 524288 )); then
    mv -f -- "$WMS_EDGE_DATA/server.log" "$WMS_EDGE_DATA/server.log.1"
  fi
  started=$SECONDS
  node "$root/server.mjs" >> "$WMS_EDGE_DATA/server.log" 2>&1 &
  child=$!
  wait "$child" || true
  child=''
  if (( SECONDS - started >= 60 )); then delay=2; fi
  sleep "$delay"
  if (( delay < 60 )); then delay=$(( delay * 2 > 60 ? 60 : delay * 2 )); fi
done
