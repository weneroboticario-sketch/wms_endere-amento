-- Escopo do resumo deve corresponder aos perfis autorizados de reposicao.
-- Migracao aditiva de seguranca, ja aplicada ao Supabase em 03/12/2026.
begin;
drop policy if exists wms_replenishment_compact_history_read
  on public.wms_replenishment_compact_history;
create policy wms_replenishment_compact_history_read
  on public.wms_replenishment_compact_history
  for select to authenticated
  using (
    (select auth.uid()) is not null
    and (select private.current_wms_role()) in
      ('ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE')
    and private.can_access_warehouse(warehouse_code)
  );
commit;
