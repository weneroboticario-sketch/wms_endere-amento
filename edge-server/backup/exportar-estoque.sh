#!/usr/bin/env bash
# Conexão de saída e backup lógico. A origem é usada apenas para leitura.
set -euo pipefail
umask 077
project='bzqulgdtfpcmkyaldssy'
: "${PGHOST:?Configure o host do Session pooler}"
: "${PGUSER:?Configure um usuário PostgreSQL dedicado}"
: "${PGPASSFILE:?Indique o arquivo local de credenciais}"
: "${PGSSLROOTCERT:?Indique o certificado oficial}"
: "${WMS_AGE_RECIPIENT:?Indique a chave pública age}"
: "${WMS_BACKUP_DIR:?Indique o diretório privado de backups}"
[[ "$PGHOST" == 'aws-1-us-west-2.pooler.supabase.com' && "$PGUSER" == *."$project" && "$PGUSER" != postgres.* ]] ||
  { echo 'Use a conexão dedicada de leitura do WMS Endereçamento.' >&2; exit 2; }
[[ -r "$PGPASSFILE" && -r "$PGSSLROOTCERT" ]] || exit 2
for command in pg_dump age node mktemp mv; do command -v "$command" >/dev/null; done
[[ -d "$WMS_BACKUP_DIR" ]] || { echo 'O diretório privado deve existir.' >&2; exit 2; }
export PGPORT=5432 PGDATABASE=postgres PGSSLMODE=verify-full PGCONNECT_TIMEOUT=10
unset PGPASSWORD PGSERVICE PGSERVICEFILE
export PGOPTIONS='-c default_transaction_read_only=on'
script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d "$WMS_BACKUP_DIR/wms-stock.XXXXXXXX")"
backup="$work/stock.dump.age"
if ! pg_dump -w --format=custom --compress=3 --lock-wait-timeout=5s --strict-names \
    --table=public.wms_stock_positions --table=public.wms_stock_import_batches |
    age --recipient "$WMS_AGE_RECIPIENT" --output "$backup.partial"; then
  printf 'Exportação interrompida. Arquivo parcial isolado em %s\n' "$work" >&2
  exit 1
fi
mv -- "$backup.partial" "$backup"
node "$script_dir/manifest.mjs" registrar "$backup" "$work/manifest.json"
