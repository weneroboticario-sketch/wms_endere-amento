# Arquivo frio de estoque VDCG

Migração: 20261224161458_vdcg_cold_stock_archive.sql. Executar somente com papel administrativo SQL, não pelo navegador do operador.

**Escopo**: VDCG, CAPTACAO e LOJA, inativos há mais de 30 dias, três saldos explicitamente zero e posição ativa equivalente do mesmo SKU/endereço, atualizada na mesma data ou depois. Outros depósitos, saldos não-zero/nulos, posições sem equivalente ativo e história recente ficam na base. A rotina usa o mesmo lock consultivo da importação e recusa lotes PROCESSING. Cada arquivo agrega até 1000 linhas completas, com SHA-256 e contagem; a retirada da tabela é transacional. Não há cron habilitado.

## Operação controlada
1. Confirmar backup independente e testar a recuperação em ambiente separado antes da movimentação em massa. Confirmar espaço livre, limites e janela com a operação; pausar importações e evitar tráfego intenso.
2. Rodar um lote de cada vez em transação separada: `select * from wms_archive.move_stock('CAPTACAO',1000);` ou LOJA.
3. Verificar retornos, checksum, contagem, integridade operacional, consumo de armazenamento e latência do sistema. Interromper em caso de divergência, importação, erro ou pressão de recursos. O resultado moved=0 indica que não encontrou candidatos naquele momento.
4. Inventário: `select id,source_type,archived_at,row_count,restored_at,sha256=encode(sha256(convert_to(payload::text,'UTF8')),'hex') as intact from wms_archive.stock_batches order by id;`.
5. Busca histórica autorizada: `select b.id as archive_batch,j from wms_archive.stock_batches b cross join lateral jsonb_array_elements(b.payload) j where j->>'codigo_material'='84213';`. O arquivo não participa da contagem de saldo ou da fila.
6. Restauração: `select wms_archive.restore_stock(2);` (substituir 2 pelo ID correto). Restaura todas as linhas exatas como inativas e com saldo zero. Colisão de ID, alteração de esquema ou erro aborta toda a transação. O payload original permanece; batch marcado como restaurado. Não reativar saldo a partir do arquivo.
7. Exportar os lotes e respectivos checksums para armazenamento de backup independente, criptografado e com acesso restrito conforme política da empresa; validar recuperação. Não apagar originais arquivados automaticamente.
8. VACUUM/ANALYZE normal para reciclagem de espaço conforme capacidade e manutenção. VACUUM FULL/reescrita requer espaço temporário e bloqueio exclusivo: não executar durante operação; planejar separadamente. Arquivar reduz linhas e índices lógicos, não garante redução imediata do tamanho físico da base.

## Validação em produção (24/12/2026)
Smoke test: arquivamento e recuperação de 10 linhas CAPTACAO em subtransação revertida. Piloto: lotes 2 (100 CAPTACAO) e 3 (100 LOJA). Nenhum cron ou compactação física executados.
