create table public.wms_product_intelligence (
 warehouse_code text not null,
 sku text not null check (sku ~ '^[0-9]{5,}$'),
 brand text not null check (brand in ('BOT','EUD','QDB')),
 product_description text not null,
 category text not null,
 abc_class text not null check (abc_class in ('A','B','C','E')),
 product_phase text,
 replacement_sku text,
 launch_cycle text,
 deactivation_cycle text,
 forecast_daily_demand numeric check (forecast_daily_demand>=0),
 target_coverage_days numeric check (target_coverage_days>=0),
 safety_stock numeric check (safety_stock>=0),
 source_stock numeric check (source_stock>=0),
 source_in_transit numeric check (source_in_transit>=0),
 source_pending_order numeric check (source_pending_order>=0),
 source_coverage_days numeric check (source_coverage_days>=0),
 source_coverage_with_transit_days numeric check (source_coverage_with_transit_days>=0),
 source_projected_coverage_days numeric check (source_projected_coverage_days>=0),
 source_at timestamptz not null,
 source_file text not null,
 primary key (warehouse_code,sku)
);
comment on table public.wms_product_intelligence is 'Supplementary industry forecast and classification, scoped to warehouse. Not operational inventory, sale history, or replenishment authorization.';
alter table public.wms_product_intelligence enable row level security;
revoke all on public.wms_product_intelligence from public,anon,authenticated;
grant select on public.wms_product_intelligence to authenticated;
create policy wms_product_intelligence_read on public.wms_product_intelligence for select to authenticated
using ((select private.has_wms_role(array['ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE'])) and warehouse_code = any ((select private.current_wms_allowed_warehouses())::text[]));
