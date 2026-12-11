alter table public.wms_replenishment_requests add column if not exists partial_completion_reason text not null default '';
create or replace function private.guard_wms_replenishment_completion_integrity()
returns trigger language plpgsql security invoker set search_path='' as $$
declare actor text:=private.current_wms_profile_id(); actor_role text:=private.current_wms_role();
begin
 if current_user<>'authenticated' then return new; end if;
 if actor_role not in ('ADMINISTRADOR','SUPERVISOR','OPERADOR') then return new; end if;
 if old.status in ('CONCLUIDO','ENTREGUE_NA_LOJA','CANCELADO') and (new.status is distinct from old.status or new.quantidade_atendida is distinct from old.quantidade_atendida or new.quantidade_solicitada is distinct from old.quantidade_solicitada or new.responsavel_id is distinct from old.responsavel_id or new.finished_at is distinct from old.finished_at or new.partial_completion_reason is distinct from old.partial_completion_reason) then
   raise exception 'Pedido encerrado: conclusão e quantidades não podem ser alteradas.' using errcode='22023';
 end if;
 if actor_role='OPERADOR' and (new.status is distinct from old.status or new.quantidade_atendida is distinct from old.quantidade_atendida or new.responsavel_id is distinct from old.responsavel_id) then
   if old.status='PENDENTE' and coalesce(old.responsavel_id,'')='' then
     if new.status is distinct from 'EM_SEPARACAO' or new.responsavel_id is distinct from actor or new.quantidade_atendida is distinct from old.quantidade_atendida then
       raise exception 'Assuma o pedido antes de registrar atendimento.' using errcode='42501';
     end if;
   elsif old.responsavel_id is distinct from actor or (coalesce(new.responsavel_id,'')<>'' and new.responsavel_id is distinct from actor) then
     raise exception 'Somente o responsável atual pode operar este pedido.' using errcode='42501';
   end if;
 end if;
 if old.status not in ('CONCLUIDO','ENTREGUE_NA_LOJA','CANCELADO') and new.status in ('CONCLUIDO','ENTREGUE_NA_LOJA') then
   if old.status not in ('ATRIBUIDO','EM_SEPARACAO','ATENDIDO_PARCIAL','SEPARADO') or coalesce(old.quantidade_atendida,0)<=0 or new.quantidade_atendida is distinct from old.quantidade_atendida or new.quantidade_solicitada is distinct from old.quantidade_solicitada then
      raise exception 'Registre o atendimento físico antes de concluir. Atualize a fila se necessário.' using errcode='22023';
   end if;
   if new.quantidade_atendida<new.quantidade_solicitada and length(btrim(coalesce(new.partial_completion_reason,'')))<3 then
      raise exception 'Conclusão parcial exige motivo da quantidade não atendida.' using errcode='22023';
   end if;
   new.quantidade_pendente:=0;
   new.finished_at:=now();
 elsif old.status not in ('CONCLUIDO','ENTREGUE_NA_LOJA','CANCELADO') then
   new.partial_completion_reason:='';
 end if;
 return new;
end $$;
drop trigger if exists trg_wms_replenishment_completion_integrity on public.wms_replenishment_requests;
create trigger trg_wms_replenishment_completion_integrity before update on public.wms_replenishment_requests for each row execute function private.guard_wms_replenishment_completion_integrity();