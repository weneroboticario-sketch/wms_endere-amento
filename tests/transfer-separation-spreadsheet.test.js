import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseSeparationSpreadsheet} from '../src/transfer-separation-spreadsheet.js';

const example = [
  ['Pedido PED-01487 · Retirar de VDCG → levar para QDCG'],
  ['Separação puxada por: Operador Exemplo · Iniciada em: 02/12/2026 08:38 · 1 itens'],
  [],
  ['COD', 'DESCRIÇÃO', 'QTD', 'Endereçamento'],
  ['85399', 'NIINA SCRT PLT SOMBRAS NEUTRALS 5,6G', '20', '8']
];

test('recognizes PED separation workbook and reads order, route, SKU, qty and address hint', () => {
  const result = parseSeparationSpreadsheet(example);
  assert.equal(result.orderCode, 'PED-01487');
  assert.equal(result.sourceCode, 'VDCG');
  assert.equal(result.destinationCode, 'QDCG');
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0], {
    sku: '85399', description: 'NIINA SCRT PLT SOMBRAS NEUTRALS 5,6G',
    quantity: 20, sourceAddress: '8', line: 5, errors: []
  });
  assert.deepEqual(result.errors, []);
  assert.match(result.rawSourceText, /PED-01487/);
  assert.match(result.rawSourceText, /Endereçamento informado: 8/);
});

test('does not intercept previous transfer formats with per-row routes', () => {
  const classic = [['COD', 'DESCRIÇÃO', 'QTD', 'Origem', 'Destino'], ['85399', 'Palette', 20, 'VDCG', 'QDCG']];
  assert.equal(parseSeparationSpreadsheet(classic), null);
});

test('rejects missing route or columns rather than inventing origin or quantity', () => {
  const noRoute = example.map(row => [...row]);
  noRoute[0][0] = 'Pedido PED-01487 · Retirar de VDCG';
  assert.ok(parseSeparationSpreadsheet(noRoute).errors.some(v => /Cabeçalho do pedido inválido/.test(v)));
  const noQty = example.map(row => [...row]); noQty[3][2] = 'VALOR';
  assert.ok(parseSeparationSpreadsheet(noQty).errors.some(v => /Colunas obrigatórias/.test(v)));
});

test('rejects invalid items, nonpositive, fractional or same origin and destination', () => {
  const invalid = example.map(row => [...row]);
  invalid[0][0] = 'Pedido PED-01487 · Retirar de VDCG → levar para VDCG';
  invalid[4] = ['85399', 'Palette', '2,5', '8'];
  assert.ok(parseSeparationSpreadsheet(invalid).errors.some(v => /iguais/.test(v)));
  assert.ok(parseSeparationSpreadsheet(invalid).errors.some(v => /Quantidade inválida/.test(v)));
});

test('retains leading zero in 4 and 5-digit codes and does not confuse address with quantity', () => {
  const list = example.map(row => [...row]);
  list[4] = ['01648', 'Test item 1', '1.000', 'RUA 3'];
  list.push(['0045', 'Test item 2', '2', '8']);
  const result = parseSeparationSpreadsheet(list);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[0].sku, '01648');
  assert.equal(result.items[0].quantity, 1000);
  assert.equal(result.items[1].sku, '0045');
  assert.equal(result.items[1].quantity, 2);
  assert.equal(result.items[1].sourceAddress, '8');
  assert.deepEqual(result.errors, []);
});

test('rejects blank data, zero quantity and invalid text SKU in the new layout', () => {
  const list = example.map(row => [...row]);
  list[4] = ['SKU', '', 0, '8'];
  const validation = parseSeparationSpreadsheet(list).errors.join(' | ');
  assert.match(validation, /Código SKU inválido/);
  assert.match(validation, /Descrição vazia/);
  assert.match(validation, /Quantidade inválida/);
});

test('integrates parser only in Excel transfer preview without removing classic import', () => {
  const script = readFileSync(new URL('../script.js', import.meta.url),'utf8');
  assert.match(script, /parseSeparationSpreadsheet\(matrix\)/);
  assert.match(script, /detectTransferHeader\(matrix\)/);
  assert.match(script, /buildTransferPreviewGroups\(separatedItems/);
});
