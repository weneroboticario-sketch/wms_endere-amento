#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
[[ "${PREFIX:-}" == */com.termux/files/usr ]] || { echo 'Execute pelo Termux.' >&2; exit 2; }
root="$HOME/.local/share/wms-edge"
boot="$HOME/.termux/boot/40-wms-edge"
for path in "$root" "$HOME/wms-edge" "$HOME/wms-edge-server" "$HOME/wms-server" "$boot"; do
  if [[ "$path" == "$HOME/wms-server" && -d "$path" && ! -L "$path" ]]; then
    if first_entry="$(find "$path" -mindepth 1 -maxdepth 1 -print -quit)" && [[ -z "$first_entry" ]]; then
      continue
    fi
  fi
  if [[ -e "$path" || -L "$path" ]]; then
    echo 'Instalação ou configuração WMS existente. Preserve a instalação e compare antes de atualizar.' >&2
    exit 2
  fi
done
if ! command -v node >/dev/null || ! command -v flock >/dev/null; then
  packages=()
  if ! command -v node >/dev/null; then packages+=(nodejs-lts); fi
  if ! command -v flock >/dev/null; then packages+=(util-linux); fi
  pkg install -y "${packages[@]}"
fi
node --input-type=module -e 'import {DatabaseSync,backup} from "node:sqlite"; if (!DatabaseSync || !backup || Number(process.versions.node.split(".")[0]) < 24) process.exit(1)' ||
  { echo 'Node 24 ou superior com SQLite integrado é necessário.' >&2; exit 2; }
mkdir -p -- "$HOME/.local/share" "$HOME/.termux/boot"
staging="$(mktemp -d "$HOME/.local/share/.wms-edge-install.XXXXXXXX")"
mkdir -- "$staging/data"
# COMPONENTES EMBUTIDOS
node -e 'require("node:fs").writeFileSync(process.argv[1],require("node:crypto").randomBytes(32).toString("hex")+"\n",{flag:"wx",mode:0o600})' "$staging/data/api.token"
printf '%s\n' '{"warehouse":"VDCG","port":8686,"intervalMs":300000,"pull":{"enabled":false},"backup":{"enabled":false}}' > "$staging/data/config.json"
mv -T -n -- "$staging" "$root"
[[ ! -d "$staging" ]] || { echo 'Outra instalação foi detectada.' >&2; exit 2; }
(
  set -o noclobber
  printf '#!/data/data/com.termux/files/usr/bin/bash\nnohup bash "%s/supervisor.sh" </dev/null >/dev/null 2>&1 &\n' "$root" > "$boot"
)
chmod 700 "$boot"
nohup bash "$root/supervisor.sh" </dev/null >/dev/null 2>&1 &
printf '%s\n' 'WMS Edge instalado em modo local. Sincronização externa e backups ficam desativados até configuração autorizada.'
