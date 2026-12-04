-- Harden public task RPC exposure without changing operational data.
-- The login identifier resolver remains reachable by anon intentionally.
-- Privileges for authenticated users are retained for existing workflows.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid, p.proname
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public'
      AND p.prosecdef
      AND p.proname = ANY(ARRAY[
        'arquivar_tarefa','atribuir_tarefa','bloquear_tarefa',
        'cancelar_tarefa','concluir_tarefa','criar_tarefa',
        'desarquivar_tarefa','gerar_codigo_tarefa','iniciar_tarefa',
        'registrar_historico_tarefa','sync_tarefa_reposicao',
        'validar_responsavel_mesmo_estoque','validar_tarefa',
        'wms_estoque','wms_perfil'
      ])
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',r.oid::regprocedure);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',r.oid::regprocedure);
  END LOOP;
END $$;
-- Re-check via has_function_privilege('anon',oid,'EXECUTE') after deploy.
-- Rollback: explicit GRANT EXECUTE ON FUNCTION <signature> TO anon
-- only for signatures whose baseline ACL was captured. Do not GRANT PUBLIC.
