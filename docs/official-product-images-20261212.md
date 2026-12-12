# Fotos oficiais no WMS — 12/12/2026

- 819 fotos individuais adicionadas: 794 por código e 25 por nome/características revisados.
- 818 pertencem à relação de 1.159 SKUs pendentes; o Impression 49577 foi incluído adicionalmente, conforme exemplo do usuário.
- Cobertura dos dois PDFs: 1.310 de 1.651 códigos com foto; 341 continuam sem correspondência suficientemente segura.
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
