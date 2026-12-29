import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../script.js', import.meta.url), 'utf8');
const body = source.match(/  function dedupeStockRows\([^]*?\n  }/)?.[0];
const guard = source.slice(source.indexOf('    var safeDuplicates = captureSafety'), source.indexOf('    var requestId =', source.indexOf('    var safeDuplicates')));
function run(rows, extraIgnored = 0, captureSafety = true) {
  const context = vm.createContext({
    normalizeSku: v => String(v || '').trim(),
    activeWarehouseCode: () => 'VDCG',
    stockPositionOperationalKey: (_source, row) => JSON.stringify([String(row.codigoMaterial || '').trim(), row.codigoEndereco || '']),
    captureSafety, sourceType: 'CAPTACAO', importMode: 'CARGA_COMPLETA'
  });
  vm.runInContext(body, context);
  const diagnostics = { safeDuplicateCount: 0, ignoredExamples: [] };
  const errors = [];
  const unique = context.dedupeStockRows('CAPTACAO', rows, errors, diagnostics);
  context.parsed = { rows: unique, ignored: rows.length - unique.length + extraIgnored, errors, ...diagnostics };
  return { unique, diagnostics, errors, validate: () => vm.runInContext(guard + '\ncompleteCapture;', context) };
}
const base = { codigoMaterial: '49793', nomeMaterial: 'ESTJ ELYSEE REG', codigoEndereco: '', semLocalizacao: true, totalFisico: 0, totalAlocado: 0, totalDisponivel: 0, isSellable: true };
test('CAPTAÇÃO accepts identical duplicate SKU with trailing nonbreaking space without doubling balance', () => {
  const r = run([base, {...base, codigoMaterial: '49793\u00a0'}]);
  assert.equal(r.unique.length, 1);
  assert.equal(r.diagnostics.safeDuplicateCount, 1);
  assert.equal(r.validate(), true);
});
test('CAPTAÇÃO does not allow a real balance conflict', () => {
  const r = run([base, {...base, totalFisico: 5, totalDisponivel: 5}]);
  assert.equal(r.errors.length, 1);
  assert.equal(r.diagnostics.safeDuplicateCount, 0);
  assert.throws(r.validate, /conflito/);
});
test('CAPTAÇÃO blocks uncertain location and missing SKU even alongside an identical duplicate', () => {
  const uncertain = run([base, {...base, semLocalizacao: false}]);
  assert.throws(uncertain.validate, /endereço inválido ou indeterminado/);
  const missing = run([base, {...base}], 1);
  assert.throws(missing.validate, /não confiável/);
});
test('CP Álamo snapshot classification retains the historical ignored-row behavior', () => {
  const r = run([base, {...base}], 0, false);
  assert.equal(r.validate(), false);
});
