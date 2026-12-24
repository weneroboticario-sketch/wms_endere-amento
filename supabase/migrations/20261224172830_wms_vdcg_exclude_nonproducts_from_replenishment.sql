-- Regra de elegibilidade da reposição automática (VDCG).
-- Não altera quantidade, endereço, pedido nem histórico.
create or replace function private.wms_stock_nonproduct_vdcg(p_warehouse text,p_sku text,p_name text)
returns boolean language sql stable security invoker set search_path = pg_catalog as $$
  select case
    when p_warehouse is distinct from 'VDCG' then false
    when exists (select 1 from public.wms_product_intelligence i where i.warehouse_code=p_warehouse and i.sku=p_sku and (i.is_antilhas or i.category='SUPORTE À VENDA')) then true
    when exists (select 1 from public.wms_product_intelligence i where i.warehouse_code=p_warehouse and i.sku=p_sku and nullif(trim(i.category),'') is not null) then false
    else upper(coalesce(p_name,'')) ~ '^(?:(?:O[.]U[.]I[.]?|OUI|BOTI|BOTICARIO|EUDORA|QDB|QUEM DISSE BERENICE|KIT)\s+)*(?:CAIXA|SACOLA|EMBALAGEM|CARTUCHO|ADESIVO|PAPEL SEDA|CINTA|LACO|LAÇO|ETIQUETA|FITA|DEM|DEMONSTRADOR|FLAC|FLACONETE|SCH|CJ FLAC|CJ SCH|CJ DEM)(?:\s|$)'
      or upper(coalesce(p_name,'')) ~ '\m(VALVULA P/EMBALAGEM|PROVADOR|TESTER|AMOSTRA|PRM)\M'
      or upper(coalesce(p_name,'')) !~ '[0-9]+(?:[.,][0-9]+)?\s*(?:ML|G|GR|GRS|KG|MG|L|LT|LITRO|LITROS)\M'
  end
$$;
create or replace function private.wms_stock_filter_replenishment_vdcg()
returns trigger language plpgsql security invoker set search_path = pg_catalog as $$
begin
  if private.wms_stock_nonproduct_vdcg(new.warehouse_code,new.codigo_material,new.nome_material) then
    new.is_sellable := false;
  end if;
  return new;
end
$$;
drop trigger if exists wms_stock_filter_replenishment_vdcg on public.wms_stock_positions;
create trigger wms_stock_filter_replenishment_vdcg
before insert or update of is_sellable,nome_material,codigo_material,warehouse_code,active on public.wms_stock_positions
for each row when (new.warehouse_code='VDCG' and new.active and new.is_sellable)
execute function private.wms_stock_filter_replenishment_vdcg();
update public.wms_stock_positions s set is_sellable=false
where s.warehouse_code='VDCG' and s.active and s.is_sellable
and private.wms_stock_nonproduct_vdcg(s.warehouse_code,s.codigo_material,s.nome_material);
