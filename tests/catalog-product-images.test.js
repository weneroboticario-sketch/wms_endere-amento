import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getCatalogProductImage, isAllowedProductImage } from '../src/catalog-product-images.js';
import catalog from '../public/data/catalog-product-images.json' with { type: 'json' };
import { mountProductPhoto } from '../src/stock-verification.js';
import { setImmediate as nextTurn } from 'node:timers/promises';

test('reviewed photos exist, remain small, have PDF provenance and preserve exact SKU', () => {
  assert.ok(Object.keys(catalog.products).length >= 30);
  for (const [sku, row] of Object.entries(catalog.products)) {
    assert.equal(row.review_status, 'VERIFIED');
    assert.match(row.source_sha256, /^[a-f0-9]{64}$/);
    assert.ok(row.source_page > 0);
    const image = fs.readFileSync(path.join('public', row.image_url));
    assert.ok(image.length < 80000);
    assert.equal(image.subarray(0, 4).toString(), 'RIFF');
    assert.ok(isAllowedProductImage(getCatalogProductImage(sku), sku));
    assert.equal(getCatalogProductImage('0' + sku), row);
  }
  assert.equal(getCatalogProductImage('87223').kind, 'REFILL');
  assert.equal(getCatalogProductImage('56470').kind, 'KIT');
  assert.notEqual(getCatalogProductImage('87223').image_url, getCatalogProductImage('90702').image_url);
  for (const sku of ['bad', '../87951', '12345678', '']) assert.equal(getCatalogProductImage(sku), null);
});

test('only exact official or own-project images of the same SKU are accepted', () => {
  const source_url = 'https://www.boticario.com.br/produto/zaad/';
  const image_url = 'https://cdn.gbmedia.com.br/imagens/product/B47950/photo.jpg';
  assert.ok(isAllowedProductImage({ image_url, source_url }, '47950'));
  assert.equal(isAllowedProductImage({ image_url, source_url }, '54457'), false);
  const storage = 'https://bzqulgdtfpcmkyaldssy.supabase.co/storage/v1/object/public/wms-product-images/47950.webp';
  assert.ok(isAllowedProductImage({ image_url: storage, source_url }, '47950'));
  for (const url of [storage.replace('47950', '54457'), storage + '?x=1', storage.replace('bzqulgdtfpcmkyaldssy', 'other'), 'javascript:alert(1)', '/images/catalogs/2026-17/47950.webp']) {
    assert.equal(isAllowedProductImage({ image_url: url, source_url }, '47950'), false);
  }
  assert.equal(isAllowedProductImage({ image_url, source_url: 'https://www.boticario.com.br.evil.test/' }, '47950'), false);
});

function domFixture(t, response) {
  class Element {
    constructor(tag) { this.tagName=tag; this.children=[]; this.listeners={}; this.isConnected=true; this.classList={add(){}}; }
    append(child) { this.children.push(child); }
    replaceChildren() { this.children=[]; }
    addEventListener(type, fn) { this.listeners[type]=fn; }
  }
  const oldDocument=globalThis.document, oldWindow=globalThis.window;
  globalThis.document={createElement:tag=>new Element(tag)};
  globalThis.window={queueMicrotask:globalThis.queueMicrotask};
  t.after(()=>{globalThis.document=oldDocument;globalThis.window=oldWindow;});
  const host=new Element('section');let current=true;
  const ctx={actor:Math.random().toString(),isCurrent:()=>current,client:{from(){return {select(){return this;},eq(){return this;},maybeSingle(){return response();}};}}};
  const image=()=>host.children[0].children[0].children.find(c=>c.tagName==='img');
  return {host,ctx,image,invalidate(){current=false;}};
}
test('actual photo component loads the reviewed refill without a saved official image',async t=>{
  const f=domFixture(t,async()=>({data:null}));mountProductPhoto(f.host,f.ctx,'087223',{compact:true});await nextTurn();
  assert.equal(f.image().src,'/images/catalogs/2026-17/87223.webp');assert.match(f.image().title,/página 77/);assert.equal(f.host.children[0].hidden,false);
});
test('saved official image keeps priority; its load error falls back once to the reviewed image',async t=>{
  const saved={image_url:'https://cdn.gbmedia.com.br/imagens/product/B47950/photo.jpg',source_url:'https://www.boticario.com.br/produto/zaad/'};
  const f=domFixture(t,async()=>({data:saved}));mountProductPhoto(f.host,f.ctx,'47950');await nextTurn();
  assert.equal(f.image().src,saved.image_url);f.image().listeners.error();assert.equal(f.image().src,'/images/catalogs/2026-17/47950.webp');
  f.image().listeners.error();assert.equal(f.image(),undefined);
});
test('unavailable image service can display reviewed photo without changing any product data',async t=>{
  const f=domFixture(t,async()=>({error:{message:'temporarily unavailable'}}));mountProductPhoto(f.host,f.ctx,'56470');await nextTurn();assert.equal(f.image().src,'/images/catalogs/2026-17/56470.webp');
});

test('the existing photo component displays an approved official name match without a PDF page',async t=>{
  const f=domFixture(t,async()=>({data:null}));mountProductPhoto(f.host,f.ctx,'052493',{compact:true});await nextTurn();
  assert.equal(f.image().src,'/images/products/52493.webp');
  assert.match(f.image().title,/Floratta My Blue/);
  assert.match(f.image().title,/associada por nome/);
  assert.doesNotMatch(f.image().title,/página|PDF/);
  assert.equal(f.host.children[0].hidden,false);
});
test('a response from a previous user or warehouse never updates the component',async t=>{
  let resolve;const wait=new Promise(r=>{resolve=r;});const f=domFixture(t,()=>wait);mountProductPhoto(f.host,f.ctx,'95166');await nextTurn();f.invalidate();resolve({data:null});await nextTurn();assert.equal(f.image(),undefined);
});
test('photo component never renders a catalog-page link or a full-page image',async t=>{
  const f=domFixture(t,async()=>({data:null}));mountProductPhoto(f.host,f.ctx,'87223');await nextTurn();
  assert.match(f.image().alt,/Foto de referência/);
  assert.doesNotMatch(f.image().src,/\/pages\//);
  const children=f.host.children[0].children[0].children;
  assert.equal(children.find(c=>c.tagName==='a'),undefined);
  assert.equal(children.find(c=>c.tagName==='small'),undefined);
});
