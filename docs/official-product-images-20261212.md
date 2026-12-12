# Fotos oficiais no WMS — 12/12/2026

- Primeiro lote: 819 fotos individuais adicionadas: 794 por código e 25 por nome/características revisados.
- 818 pertencem à relação de 1.159 SKUs pendentes; o Impression 49577 foi incluído adicionalmente, conforme exemplo do usuário.
- Cobertura após o primeiro lote: 1.310 de 1.651 códigos com foto; 341 ficaram pendentes para a busca complementar abaixo.
- Fontes: páginas públicas de produtos e sitemaps oficiais de O Boticário, Quem Disse, Berenice? e Eudora, pesquisados nesta data.
- Foram consultadas 2.120 páginas da lista oficial e 107 páginas adicionais de variantes. Dois códigos vieram de variantes explicitamente identificadas no JSON-LD do fabricante, com foto própria.
- Nomes serviram como apoio para revisão, nunca para associação automática no navegador. Foram conferidos linha, tipo, volume/peso, cor e refil/kit; códigos do WMS foram preservados.
- Em oito pós compactos QDB, a própria página oficial do SKU antigo apresenta imagem com código novo; a cor e o peso de 6g permanecem identificados separadamente.
- Arquivos locais WebP menores que 80 KB, com hash, URL de origem, nome WMS, nome oficial e código da foto registrados no manifesto.
- O componente existente prioriza fotos oficiais já salvas no banco, depois este lote e depois os 481 recortes revisados dos PDFs.
- Não há busca aproximada em tempo de execução, novas APIs pagas, dependências, migrations ou alterações de saldo/endereço/permissões.
- Não existem fotos de página inteira ou links de revista nas fotos dos produtos.

## Validação

Os testes relacionados verificam os hashes de todas as fotos, a procedência por SKU, as associações por nome, a rejeição de URLs arbitrárias e a renderização no componente existente, preservando os recortes dos PDFs e a troca segura de usuário/estoque. Lint e build executados antes da publicação.

## Ampliação por prefixo de marca

A busca nativa com B ou Q, preservando cinco dígitos, encontrou 233 fotos adicionais de código exato que estavam fora dos sitemaps. Foram testados os 341 pendentes e também a busca sem prefixo dos 108 sem resultado. As 233 fotos foram revisadas visualmente, com fonte e hash individuais; 57826 foi confirmado como Q57826, Batom Stick Semi-mate Volumão Rosa Roselelê 3,4g. Duas fontes usam URLs canônicas antigas, ainda oficiais.

Total atual: 1.052 novas fotos oficiais, sendo 1.027 por código e 25 por nome revisado. Cobertura atual dos PDFs: 1.543 de 1.651 SKUs (93,5%), restando 108 sem foto validada. Os 481 recortes anteriores e os vínculos do banco continuam preservados. Nenhuma alteração no código de operação, banco, endereçamento, saldos ou permissões.

Validação desta ampliação: 18 testes relacionados, lint e build. A regressão completa do lote anterior foi 613/623, com dez falhas preexistentes e documentadas no PR #146; esta ampliação muda somente dados, imagens e o teste correspondente.
