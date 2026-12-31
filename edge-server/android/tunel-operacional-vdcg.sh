#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
root="$HOME/.local/share/wms-edge"
identity="$root/ngrok/wms-ngrok-ed25519"
host=connect.sa.ngrok-agent.com
domain=requisite-armless-plural.ngrok-free.dev
fingerprint=SHA256:Wh3W1ub0J/eda2QcEPbrVgS6mdGxIUrbao9G5zMBvdc
program="$(cd -- "$(dirname -- "$0")" && pwd -P)/servir-captacao-vdcg.mjs"
test -s "$identity"
test -s "$root/captacao-vdcg-bootstrap/sync-status.json"
scratch="$(mktemp -d "$root/ngrok/.real.XXXXXXXX")"
node_pid=
cleanup() {
  if [[ -n "$node_pid" ]]; then kill "$node_pid" 2>/dev/null || true; fi
  rm -f -- "$scratch/known_hosts"
  rmdir -- "$scratch"
}
trap cleanup EXIT
ssh-keyscan -T 8 -t rsa "$host" > "$scratch/known_hosts" 2>/dev/null
[[ "$(ssh-keygen -lf "$scratch/known_hosts" | awk '{print $2}' | sort -u)" == "$fingerprint" ]]
node "$program" &
node_pid=$!
sleep 1
kill -0 "$node_pid"
while kill -0 "$node_pid" 2>/dev/null; do
  ssh -T -F /dev/null -i "$identity" -o IdentitiesOnly=yes -o BatchMode=yes \
    -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$scratch/known_hosts" \
    -o HostKeyAlgorithms=rsa-sha2-512,rsa-sha2-256 -o ExitOnForwardFailure=yes \
    -o ServerAliveInterval=20 -o ServerAliveCountMax=3 \
    -R "$domain:443:127.0.0.1:18747" "v2@$host" http || true
  sleep 15
done
