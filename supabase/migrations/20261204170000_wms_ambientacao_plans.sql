-- Ambientação Inteligente (WMS ONLY): isolated metadata and collaborative checklist.
-- Never changes wms_stock_positions or creates a transfer automatically.
CREATE TABLE IF NOT EXISTS public.wms_ambientacao_plans (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 warehouse_code text NOT NULL CHECK (length(warehouse_code) BETWEEN 2 AND 20),
 title text NOT NULL CHECK (length(title) BETWEEN 2 AND 160),
 cycle_code text NOT NULL DEFAULT 'NAO_INFORMADO',
 sources jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources)='array'),
 rows jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (
   jsonb_typeof(rows)='array' AND jsonb_array_length(rows)<=10000
   AND octet_length(rows::text)<=4000000
 ),
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 status text NOT NULL DEFAULT 'RASCUNHO' CHECK(status IN ('RASCUNHO','EM_ANDAMENTO','CONCLUIDA')),
 created_by uuid NOT NULL DEFAULT auth.uid(),
 updated_by uuid NOT NULL DEFAULT auth.uid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_wms_ambientacao_plans_warehouse_updated
 ON public.wms_ambientacao_plans(warehouse_code,updated_at DESC);
ALTER TABLE public.wms_ambientacao_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wms_ambientacao_plans FROM PUBLIC, anon;
GRANT SELECT,INSERT,UPDATE ON public.wms_ambientacao_plans TO authenticated;
DROP POLICY IF EXISTS wms_ambientacao_read ON public.wms_ambientacao_plans;
CREATE POLICY wms_ambientacao_read ON public.wms_ambientacao_plans
 FOR SELECT TO authenticated
 USING ((select auth.uid()) IS NOT NULL AND private.can_access_warehouse(warehouse_code)
        AND private.current_wms_role() IN('ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE'));
DROP POLICY IF EXISTS wms_ambientacao_create ON public.wms_ambientacao_plans;
CREATE POLICY wms_ambientacao_create ON public.wms_ambientacao_plans
 FOR INSERT TO authenticated
 WITH CHECK (created_by=(select auth.uid()) AND private.can_access_warehouse(warehouse_code)
             AND private.current_wms_role() IN('ADMINISTRADOR','SUPERVISOR'));
DROP POLICY IF EXISTS wms_ambientacao_update ON public.wms_ambientacao_plans;
CREATE POLICY wms_ambientacao_update ON public.wms_ambientacao_plans
 FOR UPDATE TO authenticated
 USING ((select auth.uid()) IS NOT NULL AND private.can_access_warehouse(warehouse_code)
        AND private.current_wms_role() IN('ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE'))
 WITH CHECK ((select auth.uid()) IS NOT NULL AND private.can_access_warehouse(warehouse_code)
        AND private.current_wms_role() IN('ADMINISTRADOR','SUPERVISOR','OPERADOR','ATENDENTE'));
CREATE OR REPLACE FUNCTION public.wms_ambientacao_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER
 SET search_path='' AS $$
DECLARE
 oldrow jsonb;newrow jsonb;oldstatus text;newstatus text;role text;
 oldevents int;newevents int;last_event jsonb;action text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sessão autenticada obrigatória'; END IF;
 role:=private.current_wms_role();
 IF TG_OP='INSERT' THEN
   IF role NOT IN('ADMINISTRADOR','SUPERVISOR') THEN RAISE EXCEPTION 'Apenas liderança cria planos'; END IF;
   IF EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.rows) r
      WHERE coalesce(r->>'status','PENDENTE')<>'PENDENTE'
        OR coalesce(jsonb_array_length(r->'events'),0)>0) THEN
      RAISE EXCEPTION 'Novo plano deve iniciar sem execuções; salve antes de iniciar a separação';
   END IF;
   NEW.created_by:=auth.uid();NEW.updated_by:=auth.uid();
   NEW.created_at:=now();NEW.updated_at:=now();
   RETURN NEW;
 END IF;
 IF NEW.id IS DISTINCT FROM OLD.id OR NEW.warehouse_code IS DISTINCT FROM OLD.warehouse_code
   OR NEW.created_by IS DISTINCT FROM OLD.created_by
   OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Identidade, VD e criação de plano são imutáveis';
 END IF;
 IF NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Revisão desatualizada; recarregue antes de salvar'; END IF;
 IF OLD.status='CONCLUIDA' THEN RAISE EXCEPTION 'Ambientação concluída é somente leitura'; END IF;
 IF (NEW.title,NEW.cycle_code,NEW.sources) IS DISTINCT FROM (OLD.title,OLD.cycle_code,OLD.sources)
   AND role NOT IN ('ADMINISTRADOR','SUPERVISOR') THEN
    RAISE EXCEPTION 'Apenas liderança altera guia, ciclo e descrição';
 END IF;
 IF jsonb_array_length(NEW.rows)<>jsonb_array_length(OLD.rows) THEN
    RAISE EXCEPTION 'Não é permitido substituir os itens de um plano existente; crie nova versão';
 END IF;
 FOR newrow IN SELECT value FROM jsonb_array_elements(NEW.rows)
 LOOP
   SELECT value INTO oldrow FROM jsonb_array_elements(OLD.rows)
     WHERE value->>'id'=newrow->>'id' LIMIT 1;
   IF oldrow IS NULL THEN RAISE EXCEPTION 'Identificador de posição inexistente'; END IF;
   IF oldrow->>'sku' IS DISTINCT FROM newrow->>'sku'
     OR oldrow->>'guia' IS DISTINCT FROM newrow->>'guia'
     OR oldrow->>'capacidade' IS DISTINCT FROM newrow->>'capacidade'
     OR oldrow->>'prateleira' IS DISTINCT FROM newrow->>'prateleira' THEN
     RAISE EXCEPTION 'Não altere SKU, guia, capacidade ou posição após salvar';
   END IF;
   oldstatus:=coalesce(oldrow->>'status','PENDENTE');
   newstatus:=coalesce(newrow->>'status','PENDENTE');
   IF oldstatus='APROVADO' AND oldrow IS DISTINCT FROM newrow
      THEN RAISE EXCEPTION 'Item aprovado é imutável'; END IF;
   IF oldstatus<>newstatus THEN
     IF NOT (
       (oldstatus='PENDENTE' AND newstatus IN('SEPARADO','CONFERIDO','EXCECAO'))
       OR(oldstatus='SEPARADO' AND newstatus IN('ORGANIZADO','EXCECAO'))
       OR(oldstatus='ORGANIZADO' AND newstatus IN('CONFERIDO','EXCECAO'))
       OR(oldstatus='CONFERIDO' AND newstatus IN('APROVADO','EXCECAO'))
       OR(oldstatus='EXCECAO' AND newstatus='PENDENTE')
     ) THEN RAISE EXCEPTION 'Transição de etapa inválida'; END IF;
     IF newstatus='APROVADO' AND role NOT IN('ADMINISTRADOR','SUPERVISOR') THEN
       RAISE EXCEPTION 'Aprovação exclusiva da liderança';
     END IF;
     IF oldstatus='EXCECAO' AND role NOT IN('ADMINISTRADOR','SUPERVISOR') THEN
       RAISE EXCEPTION 'Somente liderança reabre exceção';
     END IF;
     IF newstatus='SEPARADO' AND role NOT IN('ADMINISTRADOR','SUPERVISOR','OPERADOR') THEN
       RAISE EXCEPTION 'Separação restrita ao estoque';
     END IF;
     oldevents:=coalesce(jsonb_array_length(oldrow->'events'),0);
     newevents:=coalesce(jsonb_array_length(newrow->'events'),0);
     IF newevents<>oldevents+1 THEN RAISE EXCEPTION 'Toda mudança de etapa exige evento de auditoria'; END IF;
     last_event:=newrow->'events'->(newevents-1);
     action:=last_event->>'action';
     IF (newstatus='SEPARADO' AND action<>'SEPARAR')
      OR(newstatus='ORGANIZADO' AND action<>'ORGANIZAR')
      OR(newstatus='APROVADO' AND action<>'APROVAR')
      OR(newstatus='EXCECAO' AND action<>'EXCECAO')
      OR(oldstatus='EXCECAO' AND action<>'RESOLVER')
      OR(newstatus='CONFERIDO' AND action NOT IN('CONFERIR','VERIFICAR','REMOVER'))
      THEN RAISE EXCEPTION 'Evento incompatível com a etapa'; END IF;
     IF action IN('SEPARAR','ORGANIZAR','REMOVER','VERIFICAR')
       AND upper(coalesce(last_event->>'scan',''))<>upper(coalesce(newrow->>'sku','')) THEN
       RAISE EXCEPTION 'Bipagem incompatível com SKU';
     END IF;
   END IF;
 END LOOP;
 IF NEW.status='CONCLUIDA' THEN
   IF role NOT IN('ADMINISTRADOR','SUPERVISOR') THEN RAISE EXCEPTION 'Somente liderança conclui a ambientação'; END IF;
   IF EXISTS(SELECT 1 FROM jsonb_array_elements(NEW.rows) r WHERE r->>'status' NOT IN ('APROVADO','EXCECAO')) THEN
      RAISE EXCEPTION 'Ainda existem itens sem conferência/aprovação';
   END IF;
 END IF;
 NEW.updated_by:=auth.uid();NEW.updated_at:=now();
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.wms_ambientacao_guard() FROM PUBLIC,anon;
DROP TRIGGER IF EXISTS trg_wms_ambientacao_guard ON public.wms_ambientacao_plans;
CREATE TRIGGER trg_wms_ambientacao_guard BEFORE INSERT OR UPDATE ON public.wms_ambientacao_plans
 FOR EACH ROW EXECUTE FUNCTION public.wms_ambientacao_guard();
