# WMS 14 — estabilidade da CAPTAÇÃO VDCG

Incidente de 24/12/2026: lote stock-batch-f0834c1e-f32c-43db-bfc0-e94fb6c02f99, arquivo MaterialLinhaSeparacao_ad1daa26-459b-4314-b5e8-081a35b6b27d.xlsx. 32.982 linhas, 32.981 posições marcadas, 3.212 escritas, 29.803 validadas; FAILED às 14:57:36. O arquivo original ainda não foi disponibilizado. Não inferir que os 3.178 registros restantes estejam incorretos; não reimportar nem zerar em produção para teste.

## Implementação
- Fluxo WMS VDCG CAPTAÇÃO (somente), com digest SHA-256 integral, validação de quantidades e endereços, staging idempotente, prévia, confirmação explícita da origem integral e finalização transacional PostgreSQL.
- Confirmação da versão da base antes de aplicar. Retomada do mesmo manifesto após interrupção; status do servidor resolve resposta perdida. Elimina leituras repetidas de dezenas de milhares de posições pelo navegador.
- A transação aplica saldos, preserva localização dos SKUs ausentes, inativa posições antigas de SKUs presentes, aplica plano existente de endereços, confirma conjunto de vínculos, recalcula alertas, grava auditoria de mudanças e finaliza lote. Erro em qualquer parte reverte tudo. O staging concluído é removido; staging falho do mesmo operador pode ser limpo após sete dias.
- PC/MOB: invalidação de caches existente após commit, refresco de telas visíveis ao reconectar, indicador de staging separado de estoque gravado, impedimento de importação offline, versão da Central de Saúde atualizada.
- Consulta de histórico por SKU em Base de Estoque, sob demanda e restrita ao VDCG. Não é auditoria criptograficamente inviolável; histórico começa após ativação.
- Não muda regras de recomendação de reposição, outras unidades, LOJA ou CP ÁLAMO.

## Validação
Testes unitários e de PostgreSQL isolado por PGlite: digest, timeout, duplicata, saldo inválido, resposta perdida, reversão por plano de endereço inconsistente, ausência preservada, negativo, isolamento de unidade, reexecução e guardião legado. Cargas sintéticas de 32.981 e 1.137 posições, sem escrever na produção. 66 regressões selecionadas aprovadas (incluindo atualização de mocks/expectativas antigas de endereçamento).
- A cópia SQL em proposals deve ser aplicada como migração apenas ao Supabase WMS, após validação do build e confirmação de ambiente. Não aplicar no CP ÁLAMO.
- A chave privada de liberação enforce_atomic inicia false para permitir rollout compatível. Ativar apenas após verificar frontend WMS publicado e ausência de lotes CAPTAÇÃO legados PROCESSING. Isso impede clientes antigos de iniciar ou retomar importações VDCG CAPTAÇÃO sem staging. Desativar em caso de rollback de frontend.
- Validar RLS/advisors e disponibilidade das RPCs após DDL, sem executar importação real. A planilha original é necessária para reconciliar o incidente histórico.
