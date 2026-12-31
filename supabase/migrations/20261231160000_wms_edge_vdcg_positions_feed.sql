create schema if not exists private;

create table private.wms_edge_vdcg_outbox (
  event_id bigint generated always as identity primary key,
  position_id text not null,
  sequence bigint unique
);

alter table private.wms_edge_vdcg_outbox enable row level security;
revoke all on private.wms_edge_vdcg_outbox from public, anon, authenticated;

create index wms_edge_vdcg_pending
  on private.wms_edge_vdcg_outbox (event_id) where sequence is null;

create function private.wms_edge_vdcg_track_position()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_id text;
  new_id text;
begin
  if tg_op <> 'INSERT' and old.warehouse_code = 'VDCG'
      and old.source_type = 'CAPTACAO' and old.active is true and old.archived is false then
    old_id := old.id;
  end if;
  if tg_op <> 'DELETE' and new.warehouse_code = 'VDCG'
      and new.source_type = 'CAPTACAO' and new.active is true and new.archived is false then
    new_id := new.id;
  end if;
  if old_id is not null and old_id = new_id
      and row(old.codigo_material, old.codigo_endereco, old.total_fisico,
          old.total_alocado, old.total_disponivel, old.nome_material, old.estacao, old.rack,
          old.linha, old.coluna, old.is_sellable, old.batch_id, old.last_seen_batch_id)
      is not distinct from row(new.codigo_material, new.codigo_endereco, new.total_fisico,
          new.total_alocado, new.total_disponivel, new.nome_material, new.estacao, new.rack,
          new.linha, new.coluna, new.is_sellable, new.batch_id, new.last_seen_batch_id) then
    return null;
  end if;
  if old_id is not null and old_id is distinct from new_id then
    insert into private.wms_edge_vdcg_outbox(position_id) values (old_id);
  end if;
  if new_id is not null then
    insert into private.wms_edge_vdcg_outbox(position_id) values (new_id);
  end if;
  return null;
end;
$$;

revoke all on function private.wms_edge_vdcg_track_position() from public, anon, authenticated;

create trigger wms_edge_vdcg_track_position
after insert or update or delete on public.wms_stock_positions
for each row execute function private.wms_edge_vdcg_track_position();

-- The feed's first entries contain active position keys only. Source rows are untouched.
insert into private.wms_edge_vdcg_outbox(position_id)
select id from public.wms_stock_positions
where warehouse_code = 'VDCG' and source_type = 'CAPTACAO'
  and active is true and archived is false
order by id;

-- Assign contiguous cursors only to committed outbox entries. Sequence allocation
-- during a stock transaction would allow a later commit to skip an earlier entry.
create function private.wms_edge_vdcg_publish_positions()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  high_water bigint;
  published integer;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(652014, 1) then
    return 0;
  end if;
  select coalesce(max(sequence), 0) into high_water from private.wms_edge_vdcg_outbox;
  with pending as (
    select event_id from private.wms_edge_vdcg_outbox
    where sequence is null order by event_id limit 5000
  ), numbered as (
    select event_id, high_water + row_number() over (order by event_id) as next_sequence
    from pending
  )
  update private.wms_edge_vdcg_outbox as target
  set sequence = numbered.next_sequence
  from numbered where target.event_id = numbered.event_id;
  get diagnostics published = row_count;
  return published;
end;
$$;

revoke all on function private.wms_edge_vdcg_publish_positions() from public, anon, authenticated;

create function public.wms_edge_vdcg_positions_page(p_after bigint, p_limit integer)
returns table(sequence bigint, warehouse text, id text, operation text, "row" jsonb)
language sql stable security definer set search_path = '' as $$
  select queue.sequence, 'VDCG'::text, queue.position_id,
    case when stock.id is null then 'delete' else 'upsert' end,
    case when stock.id is not null then pg_catalog.jsonb_build_object(
      'id', stock.id, 'warehouse_code', stock.warehouse_code, 'source_type', stock.source_type,
      'codigo_material', stock.codigo_material, 'nome_material', stock.nome_material,
      'codigo_endereco', stock.codigo_endereco, 'total_fisico', stock.total_fisico,
      'total_alocado', stock.total_alocado, 'total_disponivel', stock.total_disponivel,
      'active', stock.active, 'is_sellable', stock.is_sellable, 'batch_id', stock.batch_id,
      'last_seen_batch_id', stock.last_seen_batch_id, 'created_at', stock.created_at,
      'estacao', stock.estacao, 'rack', stock.rack, 'linha', stock.linha, 'coluna', stock.coluna,
      'updated_at', stock.updated_at
    ) end
  from (
    select outbox.sequence, outbox.position_id
    from private.wms_edge_vdcg_outbox as outbox
    where p_after >= 0 and outbox.sequence > p_after
    order by outbox.sequence limit greatest(0, least(p_limit, 501))
  ) as queue
  left join public.wms_stock_positions as stock
    on stock.id = queue.position_id and stock.warehouse_code = 'VDCG'
    and stock.source_type = 'CAPTACAO' and stock.active is true and stock.archived is false
  order by queue.sequence;
$$;

revoke all on function public.wms_edge_vdcg_positions_page(bigint, integer) from public, anon, authenticated;
grant execute on function public.wms_edge_vdcg_positions_page(bigint, integer) to service_role;
