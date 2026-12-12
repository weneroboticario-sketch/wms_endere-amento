import catalog from '../public/data/catalog-product-images.json' with { type: 'json' };
import pages from '../public/data/catalog-product-pages.json' with { type: 'json' };

const pageCache = new Map();
export function getCatalogPageReference(rawSku) {
  const value=String(rawSku??'').trim();
  if(!/^\d{1,8}$/.test(value))return null;
  const sku=value.replace(/^0+(?=\d)/,'');
  if(pageCache.has(sku))return pageCache.get(sku);
  const ref=pages.products[sku];
  if(!ref)return null;
  const [brand,page,printedCode]=ref;
  const source=pages.sources[brand];
  if(!['boticario','qdb'].includes(brand)||!source||!Number.isInteger(page)||page<1||page>source.pages||!/^\d{5}$/.test(printedCode)||printedCode.replace(/^0+(?=\d)/,'')!==sku)return null;
  const row=Object.freeze({image_url:`/images/catalogs/${pages.cycle}/pages/${brand}/${page}.webp`,brand:source.label,source_document:source.document,source_sha256:source.sha256,source_page:page,printed_code:printedCode,reference_type:'PAGE_REFERENCE'});
  pageCache.set(sku,row);return row;
}

export function getCatalogProductReference(rawSku) {
  return getCatalogProductImage(rawSku)||getCatalogPageReference(rawSku);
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
  if (row === getCatalogProductImage(sku) || row === getCatalogPageReference(sku)) return true;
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
