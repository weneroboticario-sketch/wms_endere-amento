#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
root="$HOME/.local/share/wms-edge"
data="$root/captacao-vdcg-bootstrap"
worker="$(cd -- "$(dirname -- "$0")" && pwd -P)/sincronizar-captacao-vdcg.mjs"
boot="$HOME/.termux/boot/44-wms-vdcg-manifest"
test -s "$data/stock.sqlite"
mkdir -p -- "$HOME/.termux/boot"
if [[ -e "$boot" ]]; then
  echo 'A sincronização já está configurada.'
  bash "$boot"
  exit 0
fi
flock -n "$data/sync.lock" node "$worker" --once
(
  set -o noclobber
  printf '#!/data/data/com.termux/files/usr/bin/bash\numask 077\nnohup flock -n %q node %q </dev/null >> %q 2>&1 &\n' \
    "$data/sync.lock" "$worker" "$data/sync.log" > "$boot"
)
chmod 700 "$boot"
bash "$boot"
echo 'Sincronização contínua da Captação VDCG configurada.'
