import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import { getCatalogProductImage, getCatalogProductReference, isAllowedProductImage } from '../src/catalog-product-images.js';
import catalog from '../public/data/catalog-product-images.json' with {type:'json'};
import comparison from '../public/data/catalog-product-pages.json' with {type:'json'};
import review from '../docs/catalog-crop-review-20261212.json' with {type:'json'};

test('an exact code match without a reviewed crop never falls back to a catalog page',()=>{
  const sku=Object.keys(comparison.products).find(sku=>!catalog.products[sku]&&!getCatalogProductReference(sku));assert.ok(sku);
  assert.equal(getCatalogProductReference(sku),null);
  const page={image_url:'/images/catalogs/2026-17/pages/boticario/59.webp',reference_type:'PAGE_REFERENCE'};
  assert.equal(isAllowedProductImage(page,sku),false);
});
test('every available catalog photo is individually reviewed and cannot reference the page directory',()=>{
  for(const [sku,row] of Object.entries(catalog.products)){
    assert.equal(row.review_status,'VERIFIED');assert.equal(getCatalogProductReference(sku),row);
    assert.equal(row.image_url,`/images/catalogs/2026-17/${sku}.webp`);
    assert.doesNotMatch(row.image_url,/\/pages\//);
  }
  assert.equal(fs.existsSync('public/images/catalogs/2026-17/pages'),false);
});
test('every extracted object is covered by its exact reviewed SKU, source page and content hash',()=>{
  const approvals=new Map(review.approved.map(row=>[row.sku,row]));let objects=0;
  for(const [sku,row] of Object.entries(catalog.products)){
    if(row.extraction_method!=='PDF_IMAGE_OBJECT')continue;
    const approved=approvals.get(sku);assert.ok(approved);
    for(const key of ['source_sha256','source_page','object_index','content_sha256'])assert.deepEqual(row[key],approved[key]);
    const bytes=fs.readFileSync('public'+row.image_url);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),approved.content_sha256);
    objects++;
  }
  assert.equal(objects,457);assert.equal(Object.keys(catalog.products).length,481);
});
test('19734 is the adjacent individual Thaty object, while promotional art and misleading cosmetics are excluded',()=>{
  const row=getCatalogProductReference('19734');
  assert.equal(row.source_page,59);assert.equal(row.object_index,94);
  assert.equal(row.printed_code,'19734');assert.equal(row.extraction_method,'PDF_IMAGE_OBJECT');
  assert.ok(row.object_box[2]<row.code_box[0]);
  assert.ok(row.code_box[1]>=row.object_box[1]&&row.code_box[3]<=row.object_box[3]);
  for(const sku of ['88754','94154','90833','90502','87803','94166']){
    assert.equal(getCatalogProductImage(sku),null);
    const official=getCatalogProductReference(sku);
    if(official){assert.match(official.source_url,/^https:\/\/www\./);assert.match(official.image_url,/^\/images\/products\/\d+\.webp$/);}
  }
});
