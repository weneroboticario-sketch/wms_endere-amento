# Recuperação do WMS Endereçamento

Auditoria a partir da produção 812a522, PR #158. Repositório weneroboticario-sketch/wms_endere-amento. A recuperação de login terminou no PR #157. No incidente anterior, o Supabase registrou 140 respostas HTTP 504 para o endpoint de token em 24 horas; associação com cobrança segue sem confirmação no chamado SU-600589.

## Conclusão em lote

Os commits 1dff789 e 79e0699 introduziram a ação em Reposição, publicada no PR #149. A interface original só mostra a barra se houver itens separados pelo próprio usuário. A condição aceitava excedentes e a seleção era perdida quando a lista era renderizada novamente. Esta revisão preserva seleção dos itens visíveis se sua versão permanecer igual, exclui divergências e cancela a gravação de posições que mudarem entre seleção e confirmação. Usa a gravação individual existente e distingue confirmações efetivas de pedidos sem confirmação.

Transferências possuem etapas separadas de conferência, montagem e finalização; Caixa possui confirmação e devolução próprias; tarefas podem ter validação de evidência e pontuação. Não foi identificada uma conclusão coletiva anterior que possa ser recuperada nessas três superfícies. A matriz WMS_FEATURES.md registra o escopo de cada fluxo.

## Banco e contingência

Nenhuma migration nesta revisão. A medição anterior retornou 912.520.883 bytes. O plano de compactação, as migrations locais para replay de importação e saldo zero e a contingência IndexedDB/Pages continuam no checkout de recuperação. O backup externo restaurável, a compactação, o provisionamento de bancos e hospedagem alternativa permanecem pendentes. A auditoria não removeu registros, não alterou RLS ou permissões e não mudou o CP Álamo.

## Validação

Os testes direcionados cobrem quantidades parcial e excedente, escopo de usuário e estoque, interrupção por mudança de versão, falha parcial e deduplicação do mesmo pedido em um lote. A validação autenticada deve usar pedidos reais já separados e inspecionar a interface antes de qualquer ação operacional irreversível.

Validação local: 18 testes direcionados, lint dos arquivos modificados e build passaram. Uma consulta agregada, somente leitura, encontrou dois pedidos separados em VDCG que satisfaziam os critérios observados no banco no momento da consulta. A exibição da barra ainda depende de estar conectado com o responsável e de os pedidos estarem visíveis no filtro.

## Gestão inteligente de estoque

Base desta revisão: produção f72b634 (PR #159). O Dashboard reaproveita a fila visível, as conferências existentes e os lotes já carregados. O roteiro das ruas reutiliza a ordem numérica e o guarda de elegibilidade existentes. A migration de saldo zero substitui a exceção datada e conserva a verificação de estoque na unidade; sua validação local cobre SKU com zero inicial, saldo zero, ausente, nulo e negativo. Nenhuma solicitação real deve ser gravada como teste.

A disponibilidade de dados para giro, custos, validade e disponibilidade de colaboradores precisa ser confirmada antes de usar essas informações em recomendações. Não houve habilitação de classificação de desempenho, movimentação de saldos, novo provedor ou serviço pago.

Supabase registrou a migration 20261217193720. Passaram 23 testes direcionados, lint e build. O Chromium confirmou a prévia de Transferências com 1, 24, 50 e 100 SKUs e a regressão de navegação em seis larguras, incluindo casos dos perfis Atendente e Operador.

## Retorno visual de pedidos concluídos

A consulta de produção por SKU e período confirmou que o pedido de 4 unidades do SKU 96398 em VDCG foi concluído no banco às 15h11min08s de 17/12/2026 (UTC-4), com 4 atendidas. O pedido do SKU 87898 foi concluído às 15h11min27s, com 7 de 10 unidades atendidas. A foto exibe 15h40 e mostra 96398 na fila com zero atendidas. Existem outros IDs históricos para 96398, mas o SKU, quantidade e idade exibidos na foto coincidem com o pedido de quatro unidades concluído no dia. Não foi criado ou alterado nenhum pedido real durante a verificação.

O carregamento mesclava resultados de consultas diferentes por ordem de chegada, e o Realtime substituía versões sem verificar as datas. A revisão reconcilia por ID e versão, preserva estados terminais diante de atualizações ativas atrasadas, aproveita o canal existente, reconcilia ao voltar a conexão e protege as atualizações WMS com comparação da versão no banco. O teste usa dois dispositivos simulados e SKU 87064 sem inferir a causa do caso histórico desse SKU.

O fallback usa páginas incrementais no estoque ativo, relê a última janela de 60 segundos e mantém uma leitura completa periódica para reconciliar eventos perdidos. As atualizações locais confirmadas passam a atualizar a fila sem recarregar todas as páginas. Validação local: 31 testes direcionados, lint e build. O formato de exportação e as regras de saldo zero, histórico e autorização no banco não mudaram. A reorganização em tabela e novas ações em massa não fazem parte desta correção.

## Tabela compacta, atribuição e envios locais

Base: PR #161, commit b5136e4. Os pedidos têm linhas independentes, agrupadas por SKU dentro da mesma localização e prioridade. A seleção de atribuição é separada da conclusão e respeita a unidade e o responsável elegível. A atribuição usa gravações individuais com comparação de versão e relata falhas parciais. Os envios manuais operacionais são persistidos por usuário e estoque antes da tentativa quando IndexedDB está disponível. O reenvio é explícito, com a mesma chave, e a exportação alerta sobre pendências deste dispositivo. Nenhuma migration necessária.

Validação local: 26 testes direcionados, lint e build. Chromium em 360, 390 e 1366 px confirmou a tabela, seleção independente e retenção de dois envios no IndexedDB após recarga, com isolamento de usuário e unidade. A regressão de navegação passou em seis larguras. No Supabase de produção foi confirmado, em leitura, o índice único válido por unidade e chave de idempotência. Nenhum pedido real foi criado ou atribuído durante os testes.
