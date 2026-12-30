#!/usr/bin/env bash
# Inventário somente leitura. Não imprime argumentos de processos nem arquivos de configuração.
set -u
printf '=== WMS Endereçamento | diagnóstico do aparelho ===\n'
date -u '+Data UTC: %Y-%m-%dT%H:%M:%SZ'
if command -v getprop >/dev/null 2>&1; then
  printf 'Modelo: %s\n' "$(getprop ro.product.model)"
  printf 'Android: %s\n' "$(getprop ro.build.version.release)"
fi
printf 'Arquitetura: %s\n' "$(uname -m)"
awk '/^MemTotal:|^MemAvailable:/{print}' /proc/meminfo 2>/dev/null
df -Pk "$HOME" 2>/dev/null | awk 'NR==2 {print "Armazenamento KiB total=" $2 ", livre=" $4}'
printf 'Termux: %s\n' "${TERMUX_VERSION:-não disponível}"
for pkg in postgresql sqlite nodejs nodejs-lts python age termux-api termux-services; do
  if command -v dpkg-query >/dev/null 2>&1; then
    dpkg-query -W -f='${Status} ${Package} ${Version}\n' "$pkg" 2>/dev/null | awk '$1=="install" && $3=="installed"{print $4 " " $5}'
  fi
done
for bin in postgres pg_dump sqlite3 node python age; do
  if command -v "$bin" >/dev/null 2>&1; then "$bin" --version 2>/dev/null | head -n 1; fi
done
for dir in "$HOME/wms" "$HOME/wms-edge" "$HOME/wms-edge-server" "$HOME/wms-server" "$HOME/wms-backups" "$HOME/.local/share/wms-edge" "$HOME/.termux/boot"; do
  if [ -d "$dir" ]; then
    printf 'Diretório encontrado: %s\n' "${dir#"$HOME"/}"
    du -sk "$dir" 2>/dev/null | awk 'NR==1{print "  Espaço KiB: " $1}'
    find "$dir" -maxdepth 3 -type f \( -name PG_VERSION -o -name '*.sqlite' -o -name '*.sqlite3' -o -name '*.db' -o -name '*.dump.age' -o -name 'backup*.sh' -o -name 'sync*.sh' \) -print 2>/dev/null |
      awk 'END{print "  Arquivos de banco, backup ou sincronização encontrados: " NR}'
  fi
done
if [ -n "${PREFIX:-}" ] && [ -f "$PREFIX/var/lib/postgresql/PG_VERSION" ]; then
  printf 'Cluster PostgreSQL padrão detectado. Versão: '
  head -n 1 "$PREFIX/var/lib/postgresql/PG_VERSION"
  du -sk "$PREFIX/var/lib/postgresql" 2>/dev/null | awk 'NR==1{print "Espaço KiB do cluster: " $1}'
fi
if command -v crontab >/dev/null 2>&1; then
  crontab -l 2>/dev/null | awk '!/^[[:space:]]*#/ && tolower($0) ~ /wms/{n++} END{print "Agendamentos com referência WMS: " n+0}'
fi
ps -A -o comm= 2>/dev/null | awk 'tolower($0) ~ /^(wms[-_]|postgres$|crond$|runsvdir$)/{print "Processo: " $0}'
printf 'Bateria, Doze e funcionamento de rotinas: não verificados por este script.\n'
