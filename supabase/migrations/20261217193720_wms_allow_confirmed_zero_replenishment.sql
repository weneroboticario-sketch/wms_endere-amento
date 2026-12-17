create or replace function private.guard_wms_replenishment_available_stock()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  v_sku text := btrim(coalesce(new.codigo_material,''));
  v_keys text[];
  v_available numeric;
  v_all_balances_known boolean;
begin
  if new.status is distinct from 'PENDENTE' or coalesce(new.is_deleted,false) or coalesce(new.archived,false) then return new; end if;
  v_keys := array[v_sku];
  if v_sku ~ '^[0-9]+$' then
    v_sku := coalesce(nullif(ltrim(v_sku,'0'),''),'0');
    v_keys := v_keys || array(select lpad(v_sku, n, '0') from generate_series(length(v_sku), greatest(length(v_sku),8)) n);
  end if;
  select sum(total_disponivel), count(*) = count(total_disponivel)
    into v_available, v_all_balances_known
  from public.wms_stock_positions
  where warehouse_code = new.warehouse_code and source_type = 'CAPTACAO'
    and active is true and codigo_material = any(v_keys);
  if v_available is null or not v_all_balances_known then
    raise exception 'Saldo da Captação não confirmado para o SKU %. Atualize a consulta antes de solicitar.', new.codigo_material using errcode='22023';
  end if;
  if v_available = 0 then
    new.observacao := concat_ws(' | ', nullif(btrim(coalesce(new.observacao,'')), ''),
      'Saldo sistêmico confirmado em zero. Conferir estoque físico e entrada da NF.');
  elsif v_available < 0 then
    raise exception 'Reposição bloqueada: SKU % sem saldo disponível na Captação do estoque %. Atualize a consulta antes de solicitar novamente.', new.codigo_material, new.warehouse_code using errcode='22023';
  end if;
  return new;
end;
$$;
