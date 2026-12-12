# Fotos de produtos zerados — 12/12/2026

Foram consultados os saldos ativos do VDCG, sem alterações no banco. O escopo abrange físico zero em pelo menos uma das fontes Loja/Captação: 32179 SKUs distintos; 30.629 estavam zerados em ambas e 1.550 em apenas uma delas.

875 fotos foram adicionadas: 680 com código oficial exato e 195 correspondências revisadas por nome, tipo, linha, volume/peso e cor quando aplicável. As versões antigas preservam o SKU do WMS e registram o código oficial da foto. Os 875 códigos foram conferidos no wms_products, utilizando a descrição deste cadastro; três códigos presentes apenas nos saldos foram excluídos.

O lote foi comparado ao catálogo público oficial já pesquisado das três marcas. Foram revistas as fotos distintas e reutilizados apenas hashes de imagens já revisadas. As cinco fotos de batom Glam Micro Plump foram reconferidas na galeria oficial atual. Nenhuma imagem de página inteira foi incluída.

Os 1.052 vínculos anteriores, os 481 recortes de revista e os vínculos já salvos no banco foram preservados. O manifesto local passa a ter 1927 fotos oficiais. As imagens não dependem de quantidade positiva e ficam disponíveis em qualquer estoque que consulte o mesmo SKU, respeitando o fluxo e as permissões existentes.

Este lote não esgota a busca de todo o cadastro histórico. Ainda há 30158 códigos do escopo sem foto validada; isso não significa que não exista imagem pública para eles. Os saldos não foram alterados. Nenhuma migration, dependência ou API paga foi adicionada.

Validação: testes relacionados da consulta e das imagens, lint e build. As dez falhas preexistentes da suíte geral foram registradas no PR #146; esta ampliação altera somente imagens, manifesto, revisão e um teste de regressão.
