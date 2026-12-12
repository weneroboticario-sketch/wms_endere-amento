import catalog from '../public/data/catalog-product-images.json' with { type: 'json' };
import official from '../public/data/official-product-images.json' with { type: 'json' };

export function getOfficialProductImage(rawSku) {
  const value = String(rawSku ?? '').trim();
  if (!/^\d{1,8}$/.test(value)) return null;
  const sku = value.replace(/^0+(?=\d)/, '');
  const row = official.products[sku];
  return row?.review_status === 'VERIFIED' && row.image_url === `/images/products/${sku}.webp`
    ? row : null;
}

export function getCatalogProductReference(rawSku) {
  return getOfficialProductImage(rawSku) || getCatalogProductImage(rawSku);
}

// Reviewed mappings are versioned with the source PDF hash and page. Never infer a
// variant, refill or kit from a similar name or reuse a code from another cycle.
export function getCatalogProductImage(rawSku) {
  const value = String(rawSku ?? '').trim();
  if (!/^\d{1,8}$/.test(value)) return null;
  const sku = value.replace(/^0+(?=\d)/, '');
  const row = catalog.products[sku];
  return row?.review_status === 'VERIFIED' && row.image_url === `/images/catalogs/${catalog.cycle}/${sku}.webp`
    ? row : null;
}

export function isAllowedProductImage(row, rawSku) {
  const value = String(rawSku ?? '').trim();
  if (!/^\d{1,8}$/.test(value) || !row) return false;
  const sku = value.replace(/^0+(?=\d)/, '');
  if (row === getOfficialProductImage(sku)) return true;
  if (row === getCatalogProductImage(sku)) return true;
  try {
    const u = new URL(row.image_url), s = new URL(row.source_url);
    const source = s.protocol === 'https:' && !s.username && !s.password &&
      /^www\.(boticario|eudora|quemdisseberenice|ouiparis|belezanaweb|vult|truss)\.com\.br$/.test(s.hostname);
    const cdn = u.hostname === 'cdn.gbmedia.com.br' &&
      new RegExp('/imagens/products?/[A-Z]?0*' + sku + '/').test(u.pathname);
    const stored = u.href === `https://bzqulgdtfpcmkyaldssy.supabase.co/storage/v1/object/public/wms-product-images/${sku}.webp`;
    return source && u.protocol === 'https:' && !u.username && !u.password && !u.port && (cdn || stored);
  } catch { return false; }
}
