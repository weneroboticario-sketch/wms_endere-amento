#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077

domain="${1:?Informe o domínio ngrok do WMS}"
[[ "$domain" =~ ^[a-z0-9][a-z0-9-]*\.ngrok-free\.(dev|app)$ ]]
host=connect.sa.ngrok-agent.com
fingerprint=SHA256:Wh3W1ub0J/eda2QcEPbrVgS6mdGxIUrbao9G5zMBvdc
for command in node ssh ssh-keygen ssh-keyscan; do
  command -v "$command" >/dev/null
done
directory="$HOME/.local/share/wms-edge/ngrok"
mkdir -p -- "$directory"
identity="$directory/wms-ngrok-ed25519"
sqlite_probe="${WMS_NGROK_SQLITE_PROBE:-}"
if [[ ! -e "$identity" ]]; then
  ssh-keygen -q -t ed25519 -N '' -C wms-poco-ngrok -f "$identity"
fi
if [[ -z "$sqlite_probe" ]]; then
  printf '%s\n' 'Cadastre a chave pública abaixo em https://dashboard.ngrok.com/ssh-keys e pressione Enter.'
  ssh-keygen -y -f "$identity"
  read -r
fi

scratch="$(mktemp -d "$directory/.probe.XXXXXXXX")"
probe_pid=
cleanup() {
  if [[ -n "$probe_pid" ]]; then kill "$probe_pid" 2>/dev/null || true; fi
  rm -f -- "$scratch/known_hosts"
  rmdir -- "$scratch"
}
trap cleanup EXIT
ssh-keyscan -T 8 -t rsa "$host" > "$scratch/known_hosts" 2>/dev/null
[[ "$(ssh-keygen -lf "$scratch/known_hosts" | awk '{print $2}' | sort -u)" == "$fingerprint" ]]

if [[ -n "$sqlite_probe" ]]; then
  printf '%s\n' "${WMS_NGROK_SQLITE_TEST_KEY:?Informe a chave sintética}" | node "$sqlite_probe" &
else
  node --input-type=module -e '
  import { createServer } from "node:http";
  createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET" || req.url !== "/wms-poco-probe") {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {"Content-Type": "application/json"});
    res.end(JSON.stringify({ ok: true, mode: "synthetic-vdcg" }));
  }).listen(18746, "127.0.0.1");
' &
fi
probe_pid=$!
sleep 1
kill -0 "$probe_pid"
printf 'Rota de teste: https://%s/wms-poco-probe\n' "$domain"
ssh -T -F /dev/null -i "$identity" -o IdentitiesOnly=yes -o BatchMode=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$scratch/known_hosts" \
  -o HostKeyAlgorithms=rsa-sha2-512,rsa-sha2-256 -o ExitOnForwardFailure=yes \
  -o ServerAliveInterval=20 -o ServerAliveCountMax=3 \
  -R "$domain:443:127.0.0.1:18746" "v2@$host" http
