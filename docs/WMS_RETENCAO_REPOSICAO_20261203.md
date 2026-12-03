# Retencao de reposicoes e tarefas — preparo de limpeza definitiva

## Objetivo
Eliminar registros operacionais antigos e duplicados **sem perder o historico minimo** do que foi solicitado, atendido, por quem e quando. A limpeza definitiva so pode ocorrer depois que houver backup externo restauravel e migracao das consultas de historico e relatorios.

## Implementado nesta proposta
1. A fila de tarefas ignora CONCLUIDA/CANCELADA independentemente da flag `arquivada`. A lista de **Historico** continua exibindo encerradas e arquivadas, com limite de 300.
2. A migracao versionada `supabase/migrations/20261203140052_wms_replenishment_compact_history_prepare_20261203.sql`, ja aplicada ao Supabase, cria uma tabela resumida por reposicao concluida. Preserva ID da solicitacao, ID da tarefa, estoque, SKU, descricao, quantidades, solicitante/responsavel, datas, lote exportado e contagem/data/status do ultimo evento.
3. A tabela tem RLS de leitura restrita ao estoque permitido e nao concede escrita ao cliente.
4. **Nenhuma exclusao, truncamento ou compactacao foi aplicada. A tabela foi preenchida com 804 resumos referentes a 2.418 eventos (03/12/2026).**

## Riscos verificados
- `operacao_tarefas_historico` tem FK `ON DELETE CASCADE` para `operacao_tarefas`: excluir uma tarefa apaga seu historico detalhado.
- `sync_tarefa_reposicao` cria/atualiza tarefas em INSERT/UPDATE da solicitacao, podendo recriar espelhos removidos.
- `wms_caixa_requests`, `wms_assisted_request_items` e `wms_chat_requests` podem referenciar tarefas.
- Exportacoes, movimentos de estoque, indicadores e auditorias podem depender da solicitacao original; a tabela de resumo nao substitui o documento completo.

## Condicoes bloqueantes antes da exclusao
- [ ] Backup **externo**, concluido e com teste de restauracao (nao apenas outra tabela no mesmo banco).
- [ ] A interface e relatorios leem as entradas compactas onde necessario (inclusive filtros por responsavel, SKU e periodo).
- [ ] Os 3 tipos de referencia a tarefa foram checados novamente para cada lote, sem referencias ativas.
- [ ] A rotina `sync_tarefa_reposicao` nao consegue recriar dados eliminados; preferir remover espelho e solicitacao no mesmo fluxo controlado, mas **somente** apos migrar as consultas.
- [ ] Historico financeiro, exportacoes, movimentos de estoque e LGPD/retencao foram validados.
- [ ] Desfazer/rollback testado com restauracao de amostra a partir do backup.
- [ ] Contagens antes e depois, saldos, estoque ativo, consultas, transferencia e reposicao conferidos.
- [ ] Exclusao em lotes pequenos fora do pico operacional, com limites de tempo e monitoramento.
- [ ] Manutencao de disco planejada separadamente; `VACUUM` reutiliza espaco interno, mas nao garante reducao imediata do arquivo.

## Como verificar preparo (somente leitura)
```sql
select count(*) as summaries from public.wms_replenishment_compact_history;

select count(*) as problematic
from public.wms_replenishment_compact_history s
left join public.wms_replenishment_requests r on r.id=s.request_id
left join public.operacao_tarefas t on t.id=s.task_id
where r.id is null or t.id is null;

select count(*) filter (where status::text in ('CONCLUIDA','CANCELADA')) as finished,
       count(*) filter (where status::text not in ('CONCLUIDA','CANCELADA')) as open
from public.operacao_tarefas;
```

## Retencao sugerida
30 dias para os detalhes encerrados **somente** apos validacao da politica interna e de eventuais exigencias legais. Manter o resumo por periodo aprovado pela gestao. Nao eliminar tarefas abertas, pendentes, sem estoque, marcadas como excecao ou com dependencias.

## Observacao
A alteracao de interface anterior (PR #129) remove integralmente a listagem central de tarefas. **Nao integrar #129 como esta** antes de definir onde ficara a consulta historica unificada.
