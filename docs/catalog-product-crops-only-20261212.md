# Correção: somente imagens específicas por SKU

Esta correção substitui a abordagem anterior de páginas completas. **Uma página com o código não é uma foto individual do produto.** O fallback para página inteira e o link de página foram removidos do componente de fotos. Os 255 arquivos de páginas foram retirados desta versão; o histórico Git e o comparativo de códigos permanecem preservados.

## Extração contextual e revisão

Os dois PDFs foram reanalisados. A nova extração identifica os objetos de imagem originais do PDF e suas posições em relação aos códigos impressos, sem posições fixas para todas as páginas. Rejeita fundos grandes, ícones pequenos, associação de uma imagem a vários SKUs e reutilização de uma mesma fotografia em diferentes códigos. Extrai a imagem com sua máscara/alpha, recortando apenas bordas transparentes do próprio objeto.

Foram encontrados 600 candidatos únicos. Todos foram revisados em 15 pranchas, comparando a imagem com o SKU e a descrição atual do WMS. Foram aprovados 457 objetos e rejeitados 143 candidatos: selos, textos, amostras de cor, rostos/áreas do rosto, imagens sem produto, composições e associações de item vizinho. A revisão é registrada em `docs/catalog-crop-review-20261212.json`; cada aprovação contém SKU, hash do PDF, página, índice do objeto e hash da imagem. O script de publicação exige correspondência exata com a aprovação e rejeita arquivos alterados após a revisão.

O lote final tem **481 imagens específicas por SKU**, pois 6 dos 457 objetos aprovados substituem recortes anteriores e 24 recortes anteriores continuam válidos. Um kit conserva a foto do conjunto correspondente ao seu código; sua fotografia não é atribuída aos códigos dos componentes. Fotos oficiais já cadastradas continuam prioritárias.

**19734**: extraído o frasco azul de Thaty, objeto 94 da página física 59 do PDF Boticário; o código 19734 está ao lado dessa imagem. Não se usa mais a página inteira nem a fotografia de outra fragrância. O multipack **01314/1314** mantém seu código impresso e a imagem do multipack correto.

## Cobertura e limites

Os 1.651 códigos continuam comparados com o cadastro, mas **1.170 ainda não têm um recorte validado neste lote**. Estão relacionados em `docs/catalog-image-pending-20261212.csv`. Não se declara que esses produtos não possuam fotografia na revista: podem exigir recorte manual, revisão de imagem composta ou outra fonte que identifique corretamente tom/variante. Enquanto não há recorte validado ou foto oficial, o WMS oculta o espaço compacto ou informa ausência de foto; jamais usa página inteira como substituto.

O lote ocupa 2.120.536 bytes, com arquivos abaixo de 80 KB. As imagens são carregadas sob demanda. Nenhuma mudança de banco, RLS, saldos, endereçamento ou transferências. Mantidas as correções mobile recebidas na main durante o trabalho.

## Validação visual

Em fixture local com o componente de foto e os estilos reais do WMS, viewport 390 × 844: frasco do 19734 e multipack 1314 carregados, sem links ou imagens de páginas; largura de documento 390 px para viewport de 390 px, sem rolagem horizontal. Campos de endereço com largura aproximada de 345 px e `writing-mode: horizontal-tb`; botão Copiar em linha independente. Não é teste de login real nem afirmação de teste em Android físico. O SKU 49577, sem imagem validada desses PDFs, permanece sem fotografia em vez de receber outra imagem.

Também foram corrigidas duas referências ao construtor de eventos para `window.Event`, sem mudar o comportamento dos controles de quantidade, para atender ao lint do código mobile já existente.

## Testes

14 testes focados aprovados, lint e build aprovados. Regressão completa: 620 testes, 610 aprovados e dez falhas preexistentes. As oito falhas de base já documentadas permanecem; duas falhas de testes de importação foram reproduzidas na cópia intacta de `a7ceffd` (10 testes desses dois arquivos: oito aprovados, duas falhas). Essas importações não foram alteradas por esta correção.
