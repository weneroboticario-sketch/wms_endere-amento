import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getCatalogPageReference, getCatalogProductReference, getCatalogProductImage, isAllowedProductImage } from '../src/catalog-product-images.js';
import pages from '../public/data/catalog-product-pages.json' with { type:'json' };

test('all compared catalog codes have a valid exact-code page and a real small WebP',()=>{
  assert.equal(Object.keys(pages.products).length,1651);
  const checked=new Set();
  for(const [sku,[brand,page,printedCode]] of Object.entries(pages.products)){
    assert.equal(printedCode.replace(/^0+(?=\d)/,''),sku);
    const row=getCatalogPageReference(sku);
    assert.equal(row.reference_type,'PAGE_REFERENCE');
    assert.equal(row.printed_code,printedCode);
    assert.equal(row.source_page,page);
    assert.match(row.source_sha256,/^[a-f0-9]{64}$/);
    assert.equal(row.image_url,`/images/catalogs/2026-17/pages/${brand}/${page}.webp`);
    assert.ok(isAllowedProductImage(row,sku));
    if(!checked.has(row.image_url)){
      const bytes=fs.readFileSync('public'+row.image_url);
      assert.equal(bytes.subarray(0,4).toString(),'RIFF');assert.ok(bytes.length<=80000);
      checked.add(row.image_url);
    }
  }
  assert.ok(checked.size>200);
});
test('leading-zero codes resolve to the same product but preserve the printed code',()=>{
  const row=getCatalogPageReference('01314');
  assert.equal(row,getCatalogPageReference('1314'));
  assert.equal(row.printed_code,'01314');
  assert.ok(isAllowedProductImage(row,'1314'));assert.ok(isAllowedProductImage(row,'01314'));
  assert.equal(getCatalogPageReference('99999999'),null);
  assert.equal(getCatalogPageReference('../01314'),null);
});
test('page references are explicitly distinct from isolated product photos; reviewed crops keep priority',()=>{
  assert.equal(getCatalogProductImage('01314'),null);
  assert.equal(getCatalogProductReference('01314').reference_type,'PAGE_REFERENCE');
  assert.equal(getCatalogProductReference('87223'),getCatalogProductImage('87223'));
  assert.equal(getCatalogProductImage('87223').kind,'REFILL');
  const page=getCatalogPageReference('01314');
  assert.equal(isAllowedProductImage({...page},'01314'),false);
  assert.equal(isAllowedProductImage(page,'01317'),false);
});
