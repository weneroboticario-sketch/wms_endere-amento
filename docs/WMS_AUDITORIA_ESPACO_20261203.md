# WMS — Auditoria de armazenamento (03/12/2026)

**Escopo:** Supabase `bzqulgdtfpcmkyaldssy`, PostgreSQL 17, ambiente operacional.  
**Método:** consultas somente leitura no catálogo, estatísticas e amostras de tabelas; nenhuma exclusão aplicada.

## Resultado verificado

| Estrutura | Espaço físico | Observações |
|---|---:|---|
| Banco completo | 865 MiB | `pg_database_size` |
| `public.wms_stock_positions` | 698 MiB | 313 MiB de dados, 385 MiB de 15 índices; **1.119.636 linhas físicas consultadas** |
| `cron.job_run_details` | 115 MiB | Aproximadamente 11 mil execuções, das quais 769 constavam como falhas |
| `public.wms_replenishment_requests` | 5,0 MiB | ~3.069 pedidos |
| `public.operacao_tarefas` | 3,5 MiB | Dados operacionais |
| `public.operacao_tarefas_historico` | 2,4 MiB | Histórico detalhado |
| `public.wms_replenishment_compact_history` | 848 KiB | 804 resumos |

O estoque e o log do agendador respondem por cerca de **94%** do tamanho medido do banco. Logo, limpar somente pedidos/tarefas não resolve o maior consumo.

## Hipótese principal — posições de estoque inativas

- Estatísticas do PostgreSQL indicam **93,9% de linhas com `active=false`**; esse percentual é **estimado**, não uma contagem exata.
- O catálogo indicou ~1,12 milhão de linhas, das quais aproximadamente **1,05 milhão seriam inativas**, segundo a estimativa. O agrupamento completo sob timeout de 7 s foi interrompido, para não sobrecarregar a produção.
- `archived` aparece como `false` em 100% da amostragem estatística. As linhas inativas continuam consumindo disco e índices; não são `dead tuples` do PostgreSQL.
- Os índices somam **385 MiB**. Alguns são muito utilizados (PK: ~5,3 milhões de leituras), portanto **não excluir índices por tamanho**.
- Não foram encontrados gatilhos de usuário nem FKs apontando para `wms_stock_positions`, mas isso **não prova** ausência de dependências de API, relatórios, jobs ou auditoria.
- O fluxo atual de importação trata SKU ausente como **saldo zero sem inativar** e inativa apenas duplicidades estruturais/endereços obsoletos; o enorme conjunto inativo pode incluir herança de versões antigas.
- A interpretação comercial da posição inativa deve ser investigada antes de removê-la: não confundir saldo zero com registro descartável.

## Logs `cron.job_run_details`

- Medidos **115 MiB** de heap para aproximadamente **11 mil registros**.
- Conteúdo textual somado dos comandos/mensagens era cerca de **7,5 MiB**, além do overhead dos registros. A diferença é indício de espaço anteriormente alocado e não devolvido ao sistema operacional; não é uma medição exata de bloat.
- `n_dead_tup=0`, com `VACUUM`/autovacuum executados em 03/12; `VACUUM` comum **não compacta o arquivo físico automaticamente**.
- Job `wms-communication-push`: execução a cada minuto; houve 769 falhas no período observado, concentradas principalmente em 24 e 26/11.
- Job `wms-cron-retention`: agendado diariamente às 03:12 (cron configurado no banco). Foi identificado no cadastro, mas **não apareceu em execuções observadas**; validar primeira execução antes de afirmar efetividade.
- Não desabilitar o job de comunicação nem executar `VACUUM FULL`, `TRUNCATE` ou `DELETE` sem janela controlada e backup restaurável.

## Integridade da reposição e exportações

- 804 históricos compactos, 788 com referência de lote.
- **0** referências a lotes ausentes, **0** cruzamentos de estoque incorretos, **0** pedidos originais ausentes, **0** registros sem `task_id`.
- Há 346 lotes de exportação com 2.676 itens gravados em snapshots JSON independentes. Preservar lotes e critérios de reexportação.

## Plano de correção, por impacto

1. **Bloqueio obrigatório:** obter backup externo completo e realizar restauração de amostra em **ambiente isolado**. Não foi possível certificar backup pelo conector disponível.
2. **Estoque, maior impacto:** documentar e testar todas as consultas que dependem de linhas inativas; identificar registros antigos sem função operacional por warehouse, fonte, SKU, endereço, última importação e data. Preservar estado válido de saldo zerado e todas as posições ativas.
3. Em uma base isolada, executar remoção piloto **apenas de inativos elegíveis** com critérios comprovados, registrando quantidades e comparando saldo, endereçamento, sugestões, retirada, transferências e relatório antes/depois.
4. Em produção, somente após auditoria e backup: lotes pequenos com limite de duração, logs reversíveis e monitoramento; não executar uma remoção indiscriminada de ~1 milhão de linhas.
5. **Cron:** verificar falhas do job, primeira execução da retenção e validade da política histórica. Planejar recuperação física de espaço em janela técnica, com método suportado e restauração disponível.
6. **Índices:** revisar uso e redundância junto às consultas reais, evitando remover índices de PK, unicidade e endereço ativo.
7. **Reposição e tarefas:** continuar PR #130 sem apagar originais até migrar relatórios e pontuação. PR #129 não deve remover o histórico antes da migração.

## Sinais de conclusão

- Estoque CAPTAÇÃO e LOJA consistente em cada VD, inclusive SKU de 4 dígitos e saldo zero.
- Histórico de importação, reexportações, atribuições e pontuação preservados.
- Nenhum erro de regra de autorização por estoque.
- Sem perda de dados e sem aumento de HTTP 504 durante o trabalho.
- Espaço físico medido após a manutenção, não apenas linhas lógicas removidas.

Consultas seguras de acompanhamento: `supabase/diagnostics/wms_storage_read_only.sql`.

## Rodada adicional: criterio de exclusao piloto (03/12/2026)

- Inspecionados os **campos reais** de `wms_stock_positions`, indice ativo por SKU/endereco e fluxo `saveStockImportBatch`. Em snapshot completo o codigo atual deixa posicoes ausentes ativas com **saldo zero**; nao usar `active=false` para representar ruptura.
- O escopo sob investigacao ficou deliberadamente **somente VDCG / CAPTACAO**. Nao misturar VDCO, VDAR, outras VDs nem saldo LOJA nesta prova.
- Amostragem `TABLESAMPLE SYSTEM(1)` retornou 7.259 posicoes de VDCG/CAPTACAO, das quais 6.924 inativas; **300 inativas tinham quantidade diferente de zero**. **1.365** linhas dessa amostra passaram pelos filtros basicos `saldo 0 / sem endereco / sem hash / atualizado ha 90 dias`. Esses sao numeros da AMOSTRA, nao contagens totais nem estimativas precisas da populacao (TABLESAMPLE sorteia paginas, sujeito a vies por lote).
- Uma previa separada, SOMENTE LEITURA, com SYSTEM(0,5%) e LIMIT 300, selecionou **300** linhas sob esses filtros. **295** tinham uma linha ativa de mesmo estoque, origem, codigo textual exato (preserva zeros a esquerda) e endereco; **5 ficaram bloqueadas** por nao terem contraparte ativa exata. Os **300 lotes de importacao foram localizados** com mesma origem e estoque.
- **Nao houve DELETE nem UPDATE** na base operacional. A existencia de contraparte ativa + lote integra nao basta para liberar exclusao: ainda falta backup externo com restauracao, revisar historico de importacao e dependencias de relatorios e validar exclusao em ambiente isolado.
- SQL versionado: `supabase/diagnostics/wms_inactive_cleanup_sample_guard_20261203.sql` (BEGIN READ ONLY, timeout 6 s). Testes automatizados: `tests/wms-inactive-cleanup-preview.test.js`.
- Consulta completa para contar todas as linhas com 9 s de timeout foi cancelada em seguranca; **nao extrapolar** a amostra para prometer recuperacao de MB.
- Projeto Supabase nao tem branches de desenvolvimento listadas no momento; criar uma pode gerar custos, portanto **nenhum ambiente pago foi criado**.
- Backups automaticos diarios estao documentados para o plano Pro, mas nao foi possivel consultar a lista concreta do projeto nem realizar uma restauracao por estas ferramentas. Painel: https://supabase.com/dashboard/project/bzqulgdtfpcmkyaldssy/database/backups

## Validação adicional — testes e agendamento dos logs (03/12/2026)

- O job `wms-cron-retention` esta ativo com agenda `12 3 * * *`; `cron.timezone=GMT`. Foi cadastrado na migracao de 03/12/2026, as 12:18 UTC (apos a janela diaria de 03:12 GMT), portanto a primeira execucao programada e **04/12/2026, 03:12 GMT**. Em 03/12 16:29 UTC existiam **zero execucoes**; isto, isoladamente, nao demonstra falha.
- A tarefa `wms-communication-push` possuia 11.090 execucoes, com 769 falhas historicas `job startup timeout`; ultima falha 02/12/2026 18:42 UTC. Duas dessas falhas estavam nas ultimas 24h consultadas. Nao suspender notificacoes operacionais sem medir funcionamento atual.
- Na PR #130, testes de Logistica de Excelencia usavam datas simuladas em novembro enquanto certos gatilhos gravam `NOW()` em dezembro. Ajustamos **somente fixtures de testes**, sem mudar calculos reais, API ou pontuacao. A execucao da revisao `16a1742627abf68bcde8ff77b9f5ff4a4925329a` passou `lint`, **554 testes** e build.
- Foi acrescentado `tests/wms-inactive-cleanup-isolated-pilot.test.js`, uma simulacao **exclusiva no PGlite descartavel**, que tenta remover apenas uma duplicata inativa de saldo zero, checa saldos ativos e reverte o teste por `ROLLBACK`. O teste isolado **nao e restauracao de backup** e **nao acessa o Supabase de producao**.
- As duas limitacoes essenciais permanecem: nenhum backup externo de producao foi acessado/validado, e nenhuma restauracao de amostra real foi comprovada. Portanto nao executar exclusao fisica no Supabase nem `VACUUM FULL` ate resolucao.
