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
