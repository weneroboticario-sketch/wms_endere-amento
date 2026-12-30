#!/usr/bin/env bash
# Restauração de teste em um banco novo de uma instância local dedicada.
set -euo pipefail
umask 077
: "${WMS_LOCAL_PORT:?Informe a porta da instância PostgreSQL local de testes}"
: "${WMS_LOCAL_USER:?Informe o usuário do cluster local}"
: "${WMS_LOCAL_PASSFILE:?Indique o arquivo de senha do cluster local}"
: "${WMS_AGE_IDENTITY:?Indique o arquivo local da chave age}"
[[ $# -eq 3 ]] || { echo 'Uso: restaurar-teste.sh MANIFESTO BACKUP SEGUNDA_COPIA' >&2; exit 2; }
[[ "$WMS_LOCAL_PORT" =~ ^[0-9]{4,5}$ && "$WMS_LOCAL_PORT" != 5432 && "$WMS_LOCAL_USER" != *.* ]] || exit 2
for command in psql createdb pg_restore age node awk mktemp; do command -v "$command" >/dev/null; done
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
node "$script_dir/manifest.mjs" verificar "$1" "$2" "$3"
archive="$2"
unset PGPASSWORD PGSERVICE PGSERVICEFILE PGOPTIONS
export PGHOST=127.0.0.1 PGHOSTADDR=127.0.0.1 PGPORT="$WMS_LOCAL_PORT" PGUSER="$WMS_LOCAL_USER"
export PGPASSFILE="$WMS_LOCAL_PASSFILE" PGDATABASE=postgres PGSSLMODE=disable PGCONNECT_TIMEOUT=5
[[ "$(psql -X -w -At -v ON_ERROR_STOP=1 -c "select inet_server_addr() = '127.0.0.1'::inet")" == t ]] ||
  { echo 'O banco de restauração deve estar em loopback.' >&2; exit 2; }
work="$(mktemp -d)"
trap 'rm -f -- "$work/list"; rmdir -- "$work"' EXIT
age --decrypt --identity "$WMS_AGE_IDENTITY" "$archive" | { status=0; pg_restore --list || status=$?; cat >/dev/null; exit "$status"; } |
  awk '/^[0-9]+;.* (TABLE DATA|TABLE|CONSTRAINT|INDEX) public /' > "$work/list"
grep -q 'TABLE DATA public wms_stock_positions ' "$work/list"
grep -q 'TABLE DATA public wms_stock_import_batches ' "$work/list"
database="wms_edge_restore_$(date -u +%Y%m%d%H%M%S)_$$"
createdb -w --template=template0 "$database"
age --decrypt --identity "$WMS_AGE_IDENTITY" "$archive" |
  pg_restore -w --dbname="$database" --use-list="$work/list" --single-transaction --exit-on-error --no-owner --no-privileges
psql -X -w --dbname="$database" -v ON_ERROR_STOP=1 <<'SQL'
select count(*) as posicoes, count(*) filter(where active) as ativas,
       coalesce(sum(total_fisico),0) as fisico,
       coalesce(sum(total_alocado),0) as alocado,
       coalesce(sum(total_disponivel),0) as disponivel
from public.wms_stock_positions;
select count(*) as lotes from public.wms_stock_import_batches;
SQL
printf 'Restauração parcial executada em %s. Compare os totais com a origem da cópia.\n' "$database"
