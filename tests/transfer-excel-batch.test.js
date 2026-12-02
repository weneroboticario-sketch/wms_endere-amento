import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { combineTransferExcelPreviews } from '../src/transfer-excel-batch.js';

function parsed(fileName, orderCode, qty = 20, sourceCode = 'VDCG', destinationCode = 'QDCG') {
  const item = {sku:'85399',requestedQty:qty,sourceCode,destinationCode,errors:[]};
  return {
    fileName,
    groups: [{id:'grp-0',orderCode,sourceCode,destinationCode,items:[item],errors:[],warnings:[],responsibleId:'',skipped:false,fileName}],
    items: [item],
    errors: []
  };
}

test('separate PED files with same route create distinct groups and unique selection IDs', () => {
  const result = combineTransferExcelPreviews([
    {fileName:'separacao-PED-01487.xlsx',parsed:parsed('separacao-PED-01487.xlsx','PED-01487')},
    {fileName:'separacao-PED-01488.xlsx',parsed:parsed('separacao-PED-01488.xlsx','PED-01488',8)}
  ]);
  assert.equal(result.fileCount,2);
  assert.equal(result.groups.length,2);
  assert.equal(result.items.length,2);
  assert.equal(result.items.reduce((sum,i)=>sum+i.requestedQty,0),28);
  assert.notEqual(result.groups[0].id,result.groups[1].id);
  assert.equal(result.groups[0].fileName,'separacao-PED-01487.xlsx');
  assert.equal(result.groups[1].orderCode,'PED-01488');
  assert.deepEqual(result.errors,[]);
});

test('same PED in two different files blocks the batch and flags both groups', () => {
  const result = combineTransferExcelPreviews([
    {fileName:'A.xlsx',parsed:parsed('A.xlsx','PED-01487')},
    {fileName:'B.xlsx',parsed:parsed('B.xlsx','PED-01487',1)}
  ]);
  assert.match(result.errors.join(' | '),/repetido/);
  assert.equal(result.groups.filter(g=>g.errors.some(x=>x.includes('repetido'))).length,2);
});

test('file-specific failures do not discard other previews; they block creation', () => {
  const result = combineTransferExcelPreviews([
    {fileName:'OK.xlsx',parsed:parsed('OK.xlsx','PED-01487')},
    {fileName:'ERRO.xlsx',parsed:{groups:[],items:[],errors:['Não foi possível ler as colunas']}}
  ]);
  assert.equal(result.groups.length,1);
  assert.match(result.errors[0],/ERRO.xlsx: Não foi possível/);
  assert.equal(result.files[1].errorCount,1);
});

test('different orders remain separate even when using different destinations', () => {
  const result = combineTransferExcelPreviews([
    {fileName:'1.xlsx',parsed:parsed('1.xlsx','PED-01487',20)},
    {fileName:'2.xlsx',parsed:parsed('2.xlsx','PED-01489',5,'VDCG','VDAR')}
  ]);
  assert.equal(result.groups[0].destinationCode,'QDCG');
  assert.equal(result.groups[1].destinationCode,'VDAR');
  assert.equal(result.groups[0].items[0].requestedQty,20);
  assert.equal(result.groups[1].items[0].requestedQty,5);
});

test('retains classic route-per-row sheets, with separate internal groups per file', () => {
  const classic=parsed('old.xlsx','');
  classic.groups.push({...classic.groups[0],id:'grp-1',sourceCode:'VDCG',destinationCode:'VDAR',items:[{sku:'12345',requestedQty:2}]});
  const result=combineTransferExcelPreviews([{fileName:'old.xlsx',parsed:classic}]);
  assert.equal(result.groups.length,2);
  assert.notEqual(result.groups[0].id,result.groups[1].id);
  assert.deepEqual(result.errors,[]);
});

test('interface supports multiple selection, reports file count, and preserves per-group source filename', () => {
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const script=readFileSync(new URL('../script.js',import.meta.url),'utf8');
  assert.match(html,/<input id="transferExcelInput" type="file" accept="\.xlsx,\.xls" multiple>/);
  assert.match(script,/Array\.from\(\$\("transferExcelInput"\)\.files \|\| \[\]\)/);
  assert.match(script,/combineTransferExcelPreviews\(results\)/);
  assert.match(script,/transfer\.importFileName = group\.fileName \|\| transferState\.previewFileName/);
});
