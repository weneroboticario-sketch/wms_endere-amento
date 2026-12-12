import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import official from '../public/data/official-product-images.json' with { type: 'json' };
import { getOfficialProductImage, getCatalogProductReference, isAllowedProductImage } from '../src/catalog-product-images.js';

test('official photos keep source SKU, reviewed identity and a verified small local image', () => {
  assert.ok(Object.keys(official.products).length > 700);
  for (const [sku, row] of Object.entries(official.products)) {
    assert.match(sku, /^\d{1,8}$/);
    assert.equal(row.review_status, 'VERIFIED');
    assert.match(row.source_url, /^https:\/\/www\.(boticario|quemdisseberenice|eudora)\.com\.br\/(?:produto\/)?[^/?]+\/$/);
    assert.match(row.source_sku, /^[BQE]\d+$/);
    assert.match(row.source_image_url, new RegExp('/imagens/products?/' + row.source_sku + '/'));
    assert.ok(row.wms_product_name && row.source_product_name);
    assert.ok(['EXACT_SKU', 'REVIEWED_NAME'].includes(row.match_type));
    if (row.match_type === 'EXACT_SKU') assert.equal(row.source_sku.replace(/^[BQE]0*/, ''), sku);
    else assert.ok(row.review_notes);
    const buffer = fs.readFileSync('public' + row.image_url);
    assert.equal(buffer.subarray(0, 4).toString(), 'RIFF');
    assert.ok(buffer.length < 80000);
    assert.equal(crypto.createHash('sha256').update(buffer).digest('hex'), row.content_sha256);
    assert.equal(getOfficialProductImage('0' + sku), row);
    assert.equal(getCatalogProductReference(sku), row);
    assert.ok(isAllowedProductImage(row, sku));
    assert.equal(isAllowedProductImage({ ...row }, sku), false);
  }
});

test('a reviewed name match preserves the WMS SKU and cannot authorize arbitrary different-code images', () => {
  const row = getOfficialProductImage('52493');
  assert.equal(row.source_sku, 'B01004');
  assert.equal(row.match_type, 'REVIEWED_NAME');
  assert.equal(row.image_url, '/images/products/52493.webp');
  assert.equal(getOfficialProductImage('../52493'), null);
  assert.equal(isAllowedProductImage(row, '01004'), false);
  assert.equal(isAllowedProductImage({ image_url: row.source_image_url, source_url: row.source_url }, '52493'), false);
});

test('prefix lookup adds Q57826 as an individual Roselelê photo without changing the numeric WMS SKU', () => {
  const row=getOfficialProductImage('057826');
  assert.equal(row.source_sku,'Q57826');
  assert.match(row.source_product_name,/Roselelê/);
  assert.match(row.source_product_name,/3,4g/);
  assert.equal(row.image_url,'/images/products/57826.webp');
  assert.equal(row.match_type,'EXACT_SKU');
  assert.equal(getOfficialProductImage('Q57826'),null);
});

test('zero-stock legacy SKU keeps its own photo reference after an official product code changes', () => {
  const row=getOfficialProductImage('014175');
  assert.equal(row.source_sku,'E49577');
  assert.equal(row.match_type,'REVIEWED_NAME');
  assert.equal(row.image_url,'/images/products/14175.webp');
  assert.match(row.source_product_name,/Impression/);
  assert.match(row.wms_product_name,/IMPRESSION/);
  assert.equal(getCatalogProductReference('14175'),row);
});
