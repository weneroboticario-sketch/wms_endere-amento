-- Read-only aggregate. No replica tables, indexes, triggers or scheduled writes.
create function public.wms_edge_vdcg_read_manifest()
returns table(positions bigint, content_hash text)
language sql stable security invoker set search_path = '' as $$
  select count(*), pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
      coalesce(pg_catalog.string_agg(
        concat_ws(chr(31), id, codigo_material, coalesce(nome_material, ''), coalesce(codigo_endereco, ''),
          coalesce(trim_scale(total_fisico)::text, ''), coalesce(trim_scale(total_alocado)::text, ''),
          coalesce(trim_scale(total_disponivel)::text, ''), coalesce(estacao, ''), coalesce(rack, ''),
          coalesce(linha, ''), coalesce(coluna, ''), coalesce(is_sellable::text, ''),
          coalesce(batch_id, ''), coalesce(last_seen_batch_id, ''),
          coalesce(floor(extract(epoch from created_at) * 1000)::bigint::text, ''),
          coalesce(floor(extract(epoch from updated_at) * 1000)::bigint::text, '')),
        chr(10) order by id collate "C"), ''), 'UTF8')), 'hex')
  from public.wms_stock_positions
  where warehouse_code = 'VDCG' and source_type = 'CAPTACAO'
    and active is true and archived is false;
$$;

revoke all on function public.wms_edge_vdcg_read_manifest() from public, anon, authenticated;
grant execute on function public.wms_edge_vdcg_read_manifest() to service_role;
