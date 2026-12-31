#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
umask 077
revision=484ac23acda960a700bb964bb428d8baee7aa8d4
repository=https://github.com/weneroboticario-sketch/wms_endere-amento.git
directory="$(mktemp -d)"
trap 'printf "%s\n" "Sessão de teste encerrada."' EXIT
git -C "$directory" init -q
git -C "$directory" fetch -q --depth=1 "$repository" "$revision"
git -C "$directory" checkout -q --detach "$revision"
if command -v termux-wake-lock >/dev/null; then termux-wake-lock; fi
export WMS_NGROK_SQLITE_TEST_KEY=73796e7468657469632d766463672d707265766965772d6f6e6c792d30303031
export WMS_NGROK_SQLITE_PROBE="$directory/edge-server/android/servir-sqlite-ficticio.mjs"
bash "$directory/edge-server/android/testar-tunel-ngrok.sh" requisite-armless-plural.ngrok-free.dev
