-- Guarda fatos usados na pontuacao antes de qualquer futura exclusao.
-- Migracao ja aplicada no Supabase em 03/12/2026.
begin;

alter table public.wms_replenishment_compact_history
  add column if not exists pending_qty numeric,
  add column if not exists duration_seconds integer,
  add column if not exists claimed_by_id text,
  add column if not exists last_attended_by_id text,
  add column if not exists no_stock_by_id text,
  add column if not exists returned_to_queue_by_id text,
  add column if not exists claimed_at timestamptz,
  add column if not exists returned_to_queue_at timestamptz;

update public.wms_replenishment_compact_history s
set
  pending_qty = r.quantidade_pendente,
  duration_seconds = r.duration_seconds,
  claimed_by_id = r.claimed_by_id,
  last_attended_by_id = r.last_attended_by_id,
  no_stock_by_id = r.no_stock_by_id,
  returned_to_queue_by_id = r.returned_to_queue_by_id,
  claimed_at = r.claimed_at,
  returned_to_queue_at = r.returned_to_queue_at
from public.wms_replenishment_requests r
where r.id=s.request_id;

commit;
