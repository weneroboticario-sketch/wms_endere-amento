# Fotos das revistas — lote conferido, 12/12/2026

Foram consultados o Supabase do WMS (`bzqulgdtfpcmkyaldssy`) e o projeto Vercel `wms-endere-amento`. A produção inicial estava READY no commit `d52e73b746c7279a1f6ce7c54cace42de9670dbf`.

O banco contém `wms_product_images` com 21 vínculos e o bucket `wms-product-images`. Nenhuma escrita, alteração de schema, permissões ou saldo foi necessária para este lote: as imagens pequenas são arquivos estáticos na Vercel, usados pelo componente de fotos existente quando não existe foto oficial válida. Fotos oficiais continuam prioritárias. O leitor também reconhece a URL exata do bucket já admitida pela constraint do banco.

## Origem e cobertura

PDFs fornecidos pelo usuário: catálogo O Boticário ciclo 17/2026, 199 páginas; QDB 17, 93 páginas. **Este lote contém 30 referências visualmente conferidas, não todas as imagens das 292 páginas.** Os demais produtos precisam de conferência de associação antes de serem publicados; cores, kits e refis não são vinculados por aproximação.

Os 30 SKUs foram conferidos em `public.wms_products`. A correspondência completa está em `public/data/catalog-product-images.json`, com hash SHA-256 do PDF, página física, marca, recorte revisado e tipo PRODUCT/REFILL/KIT. SKU 87223 é o refil; 90702 é a espuma completa; 56470 é o kit, sem reutilizar sua foto para seus componentes. Nenhum vínculo por descrição aproximada ou código inventado.

Os recortes são extraídos da página renderizada; podem conservar o fundo editorial e partes de textos de origem. Não são novas fotografias de estúdio. `scripts/extract-catalog-product-images.py` reproduz este lote com os dois PDFs originais e anotações específicas destas páginas. Essas coordenadas são anotações manuais deste lote, não um localizador fixo para revistas futuras. Requer pypdf, pypdfium2 e Pillow.

## Integração

- Trinta WebPs, 280.226 bytes no total, no máximo 360 × 480 pixels e menos de 80 KB por imagem.
- Consulta e reposição reutilizam `mountProductPhoto`; descrição, estoque e localização mantêm a origem atual no Supabase.
- Carregamento lazy, prioridade da foto cadastrada, fallback para o recorte revisado e proteção contra resposta de usuário/unidade anterior.
- URLs externas continuam restritas à CDN oficial ou ao endereço exato do próprio bucket/SKU. Links arbitrários e troca de SKU são rejeitados.
- Nenhum novo recurso pago, API de IA, alteração de estoque, endereçamento, transferência ou CP Álamo. O contexto de fotos existente já exclui o CP Álamo.

## Validação

Oito testes focados aprovados: arquivos/proveniência/tamanho; códigos exatos e segurança das URLs; refil e kit distintos; componente real, prioridade/falha de imagem; serviço indisponível; troca de usuário/unidade; verificações físicas existentes. Lint e build aprovados. Os 30 recortes foram inspecionados em prancha de revisão.

A primeira regressão completa executou 611 testes: 603 aprovados e oito falhas. As mesmas oito falhas foram reproduzidas na cópia intacta de `d52e73b` (24 testes dos seis arquivos afetados: 16 aprovados, oito falhas), em endereçamento, layout atendente, overdelivery, orientação de embalagem e painel de reposição. Não houve refatoração desses módulos. O navegador integrado estava indisponível neste computador; não se declara teste em Android físico ou login interativo real.
