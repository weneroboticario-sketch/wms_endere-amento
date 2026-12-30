import test from 'node:test';
import assert from 'node:assert/strict';
import {indexedDB, IDBKeyRange} from 'fake-indexeddb';
import {createCollectorStore} from '../src/collector-store.js';
import {createCollector, enabled, statusText} from '../src/collector.js';

function fixture(t) {
  for (const [name,value] of Object.entries({indexedDB,IDBKeyRange})) {
    const old = Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(() => { if (old) Object.defineProperty(globalThis,name,old); else delete globalThis[name]; });
  }
  const state = {key:'ana:VDCG', online:false, sent:[], status:[]};
  const name = crypto.randomUUID();
  function open() {
    return createCollector({store:createCollectorStore(name), scope:()=>state.key,
      online:()=>state.online, report:text=>state.status.push(text),
      send:async items=>{ state.sent.push(items); if (state.fail) throw new Error('Sem resposta'); }});
  }
  return {state,open};
}

test('coletor desligado por padrão e estados textuais com contagem',()=>{
  assert.equal(enabled,false);
  assert.match(statusText(false,false,2),/Offline · 2 pendentes/);
  assert.match(statusText(true,false,1),/Pendente · 1 pendente/);
  assert.match(statusText(true,true,1),/Sincronizando/);
  assert.match(statusText(true,false,0),/Sincronizado · 0 pendentes/);
});
test('fila sobrevive à reabertura e à falha; reenvia o mesmo ID sem apagar o histórico',async t=>{
  const {state,open}=fixture(t);
  const item={id:'hist1',sku:'84210',warehouseCode:'VDCG'};
  assert.equal(await open().record([item]),true);
  const next=open();
  await next.sync();
  assert.equal(state.sent.length,0);
  assert.match(state.status.at(-1),/Offline · 1/);
  state.online=true; state.fail=true;
  await next.sync();
  assert.equal(await next.store.count(state.key),1);
  state.fail=false;
  await next.sync(); await next.sync();
  assert.deepEqual(state.sent,[[item],[item]]);
  assert.equal(await next.store.count(state.key),0);
  assert.deepEqual((await next.store.read(state.key,item.id)).item,item);
  assert.ok(state.status.some(text=>text.includes('Sincronizando')));
});
test('troca de usuário, estoque e saída não expõem fila nem imagem',async t=>{
  const {state,open}=fixture(t), original=state.key;
  const c=open();
  await c.record([{id:'1'}]);
  await c.store.savePhoto(original,'reference:1',{blob:new Blob(['foto'])});
  state.online=true;
  for (const key of ['ana:VDAR','bia:VDCG',null]) {
    state.key=key; await c.sync();
    if(key) assert.equal(await c.store.photo(key,'reference:1'),undefined);
  }
  assert.equal(state.sent.length,0);
  assert.equal(await c.store.count(original),1);
  assert.equal(await (await open().store.photo(original,'reference:1')).blob.text(),'foto');
  await c.store.forget(original,'reference:1');
  assert.equal(await c.store.photo(original,'reference:1'),undefined);
});
test('lotes limitados, histórico confirmado não reenviado e transação inválida desfeita',async t=>{
  const {state,open}=fixture(t), c=open();
  assert.equal(await c.record([{id:'ok'},{}]),false);
  assert.equal(await c.store.count(state.key),0);
  await c.record([{id:'confirmado'}],false);
  await c.record(Array.from({length:51},(_,i)=>({id:`hist${i}`})));
  state.online=true; await c.sync();
  assert.deepEqual(state.sent.map(part=>part.length),[50,1]);
  assert.equal(await c.store.count(state.key),0);
});
