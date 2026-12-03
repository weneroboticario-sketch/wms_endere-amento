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

## Verificacoes adicionais de 03/12/2026

- A view `public.wms_replenishment_history_unified` foi criada e aplicada com
  `security_invoker=true`. Ela usa o pedido operacional quando ele existe
  e somente usa o resumo se o original estiver ausente, sem duplicar linhas.
- Consulta de integridade: **2.665 reposicoes concluidas, 2.665 IDs distintos,
  zero duplicacoes**; as 804 compactadas ainda tem seus originais presentes.
- A view e somente leitura para `authenticated`, sem leitura por `anon`.
- A policy do resumo exige sessao autenticada, perfil
  ADMINISTRADOR/SUPERVISOR/OPERADOR/ATENDENTE e estoque permitido.
  O perfil CAIXA fica sem acesso, acompanhando a regra do pedido original.
- A interface de Historico recebe consulta paginada por SKU/ID (40 por pagina)
  na mesma tela. Tarefas de reposicao encerradas deixam de aparecer duplicadas
  na listagem de outras tarefas.
- **788 dos 804 resumos** tem `source_export_batch_id`: o vinculo com exportacoes
  precisa continuar resolvido mesmo apos qualquer exclusao.
- Os fatos para pontuacao da Logistica de Excelencia utilizam campos como
  `last_attended_by_id`, `claimed_by_id`, `claimed_at`,
  `duration_seconds` e `quantidade_pendente`.
  Em 03/12/2026 esses campos foram acrescentados ao resumo e preenchidos
  para 804 pedidos: **zero divergencias de dados**. A tabela agora ocupa
  aproximadamente 848 KB. Mesmo assim, **nao e seguro excluir os pedidos
  originais** sem migrar consultas de pontuacao, exportacao e auditoria.
- Ainda nao foi comprovada a existencia de um backup externo restauravel
  nem executado teste de restauracao. O historico compacto nao substitui backup.
- O banco PostgreSQL continua com cerca de **864 MB**; nenhuma
  exclusao definitiva ou compactacao fisica foi efetuada nesta etapa.

## Sequencia exigida antes de permitir DELETE

1. Comprovar backup completo em destino externo e restaurar amostra.
2. Preservar em resumo/estrutura especifica os fatos usados por pontuacao,
   exportacao, rastreabilidade e relatorios.
3. Testar consulta unificada em ambiente isolado simulando ausencia do original.
4. Tratar o gatilho `sync_tarefa_reposicao` e quaisquer referencias
   antes de remover espelhos de tarefa; manter tarefas abertas.
5. Habilitar exclusao apenas por lote transacional idempotente, com verificacoes
   de contagem, saldos e latencia antes/depois e rollback.
6. Fazer manutencao fisica do PostgreSQL separadamente, somente em janela segura.

## Integracao

PR #130 permanece rascunho ate validar todos os testes. PR #129 continua
separado, pois removeria partes do historico que agora sao reutilizadas.
