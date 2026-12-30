import {photoContext, showPhoto} from './collector-photos.js';
/** Image display is independent of confirmed stock and address reads. */
let requestNumber=0;
export async function showOfficialSkuImage({client,root,sku,name}){
 const ticket=++requestNumber;
 if(!root||!client||!sku)return;
 const prior=root.querySelector('[data-wms-product-photo]');
 if(prior)prior.remove();
 const wrap=document.createElement('div');
 wrap.dataset.wmsProductPhoto='1';
 wrap.style.cssText='display:flex;align-items:center;gap:12px;padding:8px 0;max-width:100%;min-height:36px';
 const caption=document.createElement('div');
 caption.style.cssText='font-size:12px;overflow-wrap:anywhere';
 caption.textContent=sku+' — '+(name||'Produto');
 wrap.append(caption);
 root.prepend(wrap);
 try{
  const cache=photoContext(sku,'official');
  const cached=cache && await cache.read();
  const {data,error}=cached ? {data:{image_url:cached.url}} : await client.from('wms_product_images').select('image_url').eq('sku',String(sku)).maybeSingle();
  if(ticket!==requestNumber||!wrap.isConnected)return;
  if(error||!data?.image_url)return;
  const parsed=new URL(data.image_url);
  if(parsed.protocol!=='https:'||!parsed.hostname.endsWith('gbmedia.com.br'))return;
  const photo=document.createElement('img');

  photo.alt='Imagem do produto '+sku;
  photo.loading='lazy';
  photo.decoding='async';
  photo.style.cssText='width:76px;height:76px;object-fit:contain;flex-shrink:0;border-radius:8px';
  photo.onerror=()=>photo.remove();
  showPhoto(photo,{image_url:parsed.href},cache,cached);
  wrap.prepend(photo);
 }catch{/* A photo must never prevent SKU/stock consultation. */}
}
