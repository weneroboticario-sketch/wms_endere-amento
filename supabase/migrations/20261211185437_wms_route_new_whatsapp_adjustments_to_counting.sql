create or replace function private.guard_wms_assisted_stock_request()
returns trigger language plpgsql security invoker set search_path='' as $$
declare v_warehouse text; v_payload jsonb; v_balance numeric; v_sku text; v_choice text;
begin
 if new.kind='ADJUSTMENT' then
   raise exception 'SKU %: registre a contagem na fila de acuracidade, sem criar uma tarefa de ajuste pelo WhatsApp.',new.sku using errcode='22023';
 end if;
 if new.kind <> 'REPLENISHMENT' then return new; end if;
 select warehouse_code,approved_payload into v_warehouse,v_payload from public.wms_assisted_requests where id=new.request_id;
 select value->>'verificationChoice' into v_choice from jsonb_array_elements(v_payload) where value->>'sourceLine'=new.source_line::text;
 if v_choice is distinct from 'NO' or length(btrim(coalesce(new.observation,'')))<3 then
   raise exception 'SKU %: informe o motivo e se precisa de verificação. Verificações devem ser registradas separadamente.',new.sku using errcode='22023';
 end if;
 v_sku:=coalesce(nullif(ltrim(new.sku,'0'),''),'0');
 select capture_available into v_balance from private.wms_verify_stock_snapshot(v_warehouse,v_sku);
 if coalesce(v_balance,0)<=0 then
   raise exception 'SKU % sem saldo disponível. Registre o motivo/verificação na fila de acuracidade; não aprove como abastecimento.',new.sku using errcode='22023';
 end if;
 return new;
end $$;