import {escapeHtml} from "./utils.js";

/** Presentation-only: do not modify scanner, location lookup, or stock. */
export function shelfCompactAddressHtml({code,rua,rack,linha,letra},count){
 const esc=v=>escapeHtml(String(v??""));
 const street=String(rua).padStart(2,"0");
 return [
  '<div class="shelf-compact-address"><div><small>PRATELEIRA CONSULTADA</small><strong>'+esc(code)+'</strong></div>',
  '<span class="shelf-compact-count">'+count+' '+(count===1?'produto':'produtos')+'</span></div>',
  '<details class="shelf-compact-technical"><summary>Detalhes do endereço</summary>',
  '<div class="shelf-compact-technical-grid">',
  '<span><small>Rua</small><strong>'+esc(street)+'</strong></span>',
  '<span><small>Rack</small><strong>'+esc(rack)+'</strong></span>',
  '<span><small>Linha</small><strong>'+esc(linha)+'</strong></span>',
  '<span><small>Posição</small><strong>'+esc(letra)+'</strong></span>',
  '</div></details>'
 ].join("");
}
export function shelfCompactProductHtml({sku,productName,areaName},quantityLabel){
 const esc=v=>escapeHtml(String(v??""));
 const safeSku=esc(sku);
 return [
  '<article class="shelf-compact-product">',
  '<div class="shelf-compact-product-head"><div class="shelf-compact-product-title">',
  '<strong>'+safeSku+'</strong><span>'+esc(productName||"Produto sem descrição")+'</span></div>',
  '<button class="shelf-compact-sku-link" data-shelf-sku="'+safeSku+'" type="button" aria-label="Consultar detalhes do SKU '+safeSku+'">Consultar SKU</button></div>',
  '<div class="shelf-compact-product-meta">',
  '<span><small>Saldo CAPTAÇÃO neste endereço</small><strong>'+esc(quantityLabel)+'</strong></span>',
  '<span><small>Área</small><strong>'+esc(areaName||"Não informada")+'</strong></span></div>',
  '</article>'
 ].join("");
}
