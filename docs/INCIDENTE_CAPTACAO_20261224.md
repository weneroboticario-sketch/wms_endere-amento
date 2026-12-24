# Incidente CAPTAÇÃO — VDCG — 24/12/2026

**Rascunho. Não publicar como correção definitiva.** Produção permaneceu intocada.
Base de produção: be3592c13227a046ea4bb62c79d8aeed86055de7, Vercel dpl_CTJLaSQCZMMLFeMGtT6X7r1ijsRy.
Lote stock-batch-f0834c1e-f32c-43db-bfc0-e94fb6c02f99, MaterialLinhaSeparacao_ad1daa26-459b-4314-b5e8-081a35b6b27d.xlsx.
32.982 linhas; 32.981 posições ativas com last_seen_batch_id igual ao lote, das quais 3.212 com batch_id igual ao lote; 1.137 posições ativas positivas. Registro FAILED às 14:57:36 local, 29.803 validadas. O erro declarado é "Validação incompleta". O delta de 3.178 ainda exige confronto linha a linha com o arquivo original, não encontrado na busca da Library. Não concluir que essas posições estão erradas. Logs PostgreSQL 57014 registram timeout em consultas de estoque e reposição.

## Causa estrutural
`saveStockImportBatch` persiste upsert e presença em transações independentes antes da validação. O teste existente "failure after a committed chunk" explicitamente exige que saldo alterado sobreviva à falha. Uma transação final deve assegurar estoque, presença, saldo ausente, vínculo e alerta de uma vez. A paginação de leitura em OFFSET concorrentes aumenta risco de timeout e de visão inconsistente; não há prova de que explique todos os 3.178 itens.

## Entregue neste rascunho
- Transporte de staging isolado e idempotente por posição inicial de chunk, com separação de staged/committed, validação básica e controle de erro. Não ligado ao fluxo produtivo.
- Proposta SQL de armazenamento temporário, com escopo VDCG, autenticação e RLS. Não é migração, não aplicada; testar em ambiente isolado.
- 4 testes unitários do transporte (32.981 posições, timeout após recebimento, permissão negada, duplicata/valor inválido), todos aprovados. 8 testes históricos em extração do código de produção passaram; não constituem teste de integração.
## Gate obrigatório antes da publicação
1. Recuperar o arquivo original, confirmar origem VDCG e cobertura integral sem filtros; SHA-256 da representação canônica e prévia por SKU/endereço, divergências explícitas e negativos. Não recuperar nem zerar estoque com base só no log.
2. Integrar manifesto completo ao fluxo WMS (não CP ÁLAMO). Confirmar escopo e aprovação por usuário autenticado antes de qualquer intenção de zeragem. Não usar status/contador local como fonte de verdade.
3. Implementar finalizador único SQL: lock por warehouse/source e verificação de concorrência/versão; conferir integridade/digest, continuidade dos chunks, quantidade e unicidade de chaves; calcular mudanças set-based; revalidar todos os valores antes de zeragem; conservar última localização dos ausentes; substituir endereços somente dos SKUs presentes no snapshot, inclusive sem localização; conservar classificação comercial do servidor e histórico; recalcular alertas; finalizar lote somente na mesma transação; se resposta perdida, consultar status e retornar resultado idempotente. Não usar transações HTTP independentes para writes finais.
4. Bloquear antigos clientes de executar o fluxo CAPTAÇÃO legado, exclusivamente WMS VDCG, após compatibilidade confirmada. Não alterar CP ÁLAMO. Retenção/limpeza de staging separada e segura. Testar 32.981 e 1.137 linhas, rollback por falha em todas etapas, duplicatas, troca de endereço, sem localização, SKU ausente, RLS e concorrência, timeout com resposta perdida, teste de desempenho.
5. Só após todos os testes em banco isolado e preview Vercel, publicar com plano de rollback e checagem de integridade. Não usar carga produtiva como teste.
