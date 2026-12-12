# Comparação completa de códigos das duas revistas com o WMS

Esta entrega amplia e substitui a limitação de cobertura do lote inicial de 30 fotos. Os dois PDFs fornecidos foram examinados: 199 páginas de O Boticário e 93 de QDB, ciclo 17/2026.

## Resultado

Foram localizados **1.651 códigos impressos distintos** e todos têm correspondência no cadastro `public.wms_products` do projeto Supabase `bzqulgdtfpcmkyaldssy`. Nenhum produto foi inventado, cadastrado por semelhança de nome ou substituído por outro SKU. Não houve conflito de descrições nos aliases consultados.

Treze códigos exigiram equivalência de zero à esquerda: 01302, 01314, 01317, 01697, 02215, 02483, 04431, 04438, 04481, 04520, 05009, 05125 e 05546. Os aliases presentes no banco mantêm suas descrições; o código original da revista permanece visível no link. Nenhum cadastro foi renumerado.

A comparação detalhada está em `docs/catalog-code-comparison-20261212.csv`, com código impresso, chave normalizada para consulta, SKUs correspondentes no WMS, descrição atual e páginas em cada revista. O comparativo é uma fotografia do cadastro em 12/12/2026, não uma rotina para gravar produtos automaticamente em ciclos futuros.

As páginas indicadas são as páginas físicas do arquivo PDF, incluindo capas e páginas iniciais; podem diferir da numeração impressa no rodapé. A interface identifica explicitamente essa referência como página do PDF.

## Aplicação no sistema

- Fotos oficiais existentes continuam prioritárias.
- Os 30 recortes individuais já conferidos são preservados.
- Para os demais códigos, existe referência visual da **página completa**, identificada como tal; não é apresentada como foto isolada ou recorte confirmado daquele produto.
- O link da revista mostra código impresso, marca e página, e permite abrir/ampliar a imagem sem alterar o formulário operacional.
- A foto oficial ou o recorte também recebem o link para a página que contém o código, quando disponível.
- Cores, refis e kits não recebem automaticamente a fotografia de um item semelhante. A página pode apresentar vários produtos e o sistema orienta a conferir o código.

Foram exportadas 255 páginas únicas necessárias às referências, em WebP, totalizando 15.505.606 bytes. Cada arquivo tem no máximo 80 KB; o carregamento é lazy, somente da imagem exibida, e páginas compartilhadas por SKUs não são duplicadas. O arquivo compacto `public/data/catalog-product-pages.json` registra fonte/hash e associação por código. Não é necessário enviar os PDFs originais para o aplicativo nem contratar outro serviço.

`scripts/build-catalog-page-references.py` reproduz a comparação com os PDFs e um snapshot explícito do cadastro. Procura códigos numéricos impressos, cruza a chave com o cadastro e associa a página que realmente contém o código. Não tenta localizar produtos por posições fixas e não atribui um recorte automaticamente. Códigos ausentes ou conflitantes seriam excluídos da associação e registrados no CSV.

Nenhuma alteração de schema, RLS, saldos, endereços ou registros de produtos. O Supabase foi usado somente para a conferência do cadastro. Os ativos e referências são publicados no projeto Vercel existente do WMS. O componente continua protegido pelo contexto de usuário/unidade e excluído do CP Álamo.

## Validação

Doze testes focados aprovados, cobrindo os 1.651 vínculos, presença/tamanho/formato de cada página, zeros à esquerda, distinção entre página completa e foto individual, prioridade da foto oficial/recortes, fallback, segurança de URLs e resposta obsoleta após troca de usuário/unidade. Lint e build aprovados.

Regressão completa: 619 testes, 611 aprovados, oito falhas idênticas às previamente reproduzidas na base publicada intacta (endereçamento, layout de atendente, overdelivery, orientação de embalagem e painel de reposição). Não houve correção nem refatoração desses módulos. As páginas QDB 41 e Boticário 98 foram inspecionadas visualmente para verificar, respectivamente, 04431 e 88694. O navegador integrado não estava disponível; não se declara validação em celular físico nem login interativo.
