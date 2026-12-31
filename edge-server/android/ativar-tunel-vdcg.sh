#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
root="$HOME/.local/share/wms-edge"
data="$root/captacao-vdcg-bootstrap"
boot="$HOME/.termux/boot/45-wms-vdcg-tunel"
command="$(cd -- "$(dirname -- "$0")" && pwd -P)/tunel-operacional-vdcg.sh"
test -s "$data/sync-status.json"
test -s "$root/ngrok/wms-ngrok-ed25519"
mkdir -p -- "$HOME/.termux/boot"
if [[ ! -e "$boot" ]]; then
  (
    set -o noclobber
    printf '#!/data/data/com.termux/files/usr/bin/bash\numask 077\nnohup flock -n %q bash %q </dev/null >>%q 2>&1 &\n' \
      "$data/tunnel.lock" "$command" "$data/tunnel.log" > "$boot"
  )
fi
chmod 700 "$boot"
bash "$boot"
echo 'Túnel real solicitado. Registro local:'
sleep 3
if [[ -f "$data/tunnel.log" ]]; then tail -n 8 -- "$data/tunnel.log"; fi
