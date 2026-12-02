// Pure reader for the PED-XXXXX separation spreadsheet. It never writes inventory
// or transfers; the normal transfer preview/validation workflow owns those actions.
function normalizedHeader(value) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function text(value) { return String(value ?? '').trim(); }

function parseQuantity(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  const raw = text(value).replace(/\s/g, '');
  if (!raw) return null;
  let normalized = raw;
  if (/^\d{1,3}(?:\.\d{3})+(?:,0+)?$/.test(raw)) normalized = raw.replace(/\./g, '').replace(/,0+$/, '');
  else if (/^\d+(?:[.,]0+)?$/.test(raw)) normalized = raw.replace(/[.,]0+$/, '');
  else return null;
  const qty = Number(normalized);
  return Number.isSafeInteger(qty) && qty > 0 ? qty : null;
}

const HEADER_FIELDS = {
  sku: new Set(['cod', 'codigo', 'sku', 'codmaterial', 'codigomaterial']),
  description: new Set(['descricao', 'produto', 'nomematerial', 'nome', 'item']),
  quantity: new Set(['qtd', 'qtde', 'quantidade', 'qtdtransferir']),
  sourceAddress: new Set(['enderecamento', 'endereco', 'localizacao'])
};

function findHeader(matrix) {
  for (let rowIndex = 0; rowIndex < Math.min(25, matrix.length); rowIndex += 1) {
    const row = matrix[rowIndex] || [];
    const map = {};
    row.forEach((cell, columnIndex) => {
      const value = normalizedHeader(cell);
      for (const [field, aliases] of Object.entries(HEADER_FIELDS)) {
        if (aliases.has(value) && map[field] === undefined) map[field] = columnIndex;
      }
    });
    if (['sku', 'description', 'quantity'].every(field => map[field] !== undefined)) return {...map, rowIndex};
  }
  return null;
}

/**
 * Recognizes spreadsheets with:
 * A1: Pedido PED-01487 · Retirar de VDCG → levar para QDCG
 * A2: Separação puxada por: ...
 * A4: COD | DESCRIÇÃO | QTD | Endereçamento
 * Returns null for non-PED formats so the legacy parser is unchanged.
 */
export function parseSeparationSpreadsheet(matrix) {
  if (!Array.isArray(matrix)) return null;
  const title = (matrix.slice(0, 5).flatMap(row => row || []).map(text).find(value => /^pedido\s+PED[-\s]?\d+\b/i.test(value)) || '');
  if (!title) return null;
  const match = title.match(/^Pedido\s+(PED[-\s]?\d+)\s*[·•:;\-]\s*Retirar\s+de\s+([A-Z0-9_-]+)\s*(?:→|->|=>)\s*levar\s+para\s+([A-Z0-9_-]+)\s*$/i);
  const orderCode = (title.match(/^Pedido\s+(PED[-\s]?\d+)/i)?.[1] || '').toUpperCase().replace(/\s+/, '-');
  const errors = [];
  if (!match) errors.push('Cabeçalho do pedido inválido: informe origem e destino no formato "Retirar de VDCG → levar para QDCG".');
  const sourceCode = match ? match[2].toUpperCase() : '';
  const destinationCode = match ? match[3].toUpperCase() : '';
  if (match && sourceCode === destinationCode) errors.push('Origem e destino do pedido não podem ser iguais.');
  const header = findHeader(matrix);
  if (!header) errors.push('Colunas obrigatórias ausentes: COD, DESCRIÇÃO e QTD.');
  const detailLine = (matrix.slice(0, header ? header.rowIndex : 5).flatMap(row => row || []).map(text).find(value => /^Separa[cç][aã]o\s+puxada\s+por:/i.test(value)) || '');
  const items = [];
  if (header) for (let index = header.rowIndex + 1; index < matrix.length; index += 1) {
    const row = matrix[index] || [];
    if (!row.some(cell => text(cell))) continue;
    const sku = text(row[header.sku]);
    const description = text(row[header.description]);
    const quantity = parseQuantity(row[header.quantity]);
    const sourceAddress = header.sourceAddress === undefined ? '' : text(row[header.sourceAddress]);
    const itemErrors = [];
    if (!/^\d{4,14}$/.test(sku)) itemErrors.push('Código SKU inválido');
    if (!description) itemErrors.push('Descrição vazia');
    if (quantity === null) itemErrors.push('Quantidade inválida: informe um inteiro positivo');
    items.push({sku, description, quantity: quantity ?? 0, sourceAddress, line: index + 1, errors: itemErrors});
    if (itemErrors.length) errors.push('Linha ' + (index + 1) + ': ' + itemErrors.join(', '));
  }
  if (header && !items.length) errors.push('Nenhum produto encontrado no pedido.');
  // A short address such as "8" is an unverified hint, not a validated WMS address.
  const rawSourceText = [title, detailLine, ...items.filter(i => i.sourceAddress).map(i => 'Linha ' + i.line + ': SKU ' + i.sku + ' - Endereçamento informado: ' + i.sourceAddress)].filter(Boolean).join('\n');
  return {orderCode, sourceCode, destinationCode, items, errors, rawSourceText, title, detailLine};
}
