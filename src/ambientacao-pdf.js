// Planograma PDF: leitura local e conservadora. Texto ausente/ambíguo nunca vira SKU confirmado.
import {normalizeGuide} from "./ambientacao-domain.js";
const PDFJS_URL="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const WORKER_URL="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const MAX_BYTES=24*1024*1024,MAX_PAGES=80;
const SKU=/^\d{4,7}[A-Z]{0,3}$/i;
const clean=v=>String(v??"").replace(/\s+/g," ").trim();
const normalized=v=>clean(v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
const near=(a,b,d=9)=>Math.abs(a-b)<=d;
const coord=(v,k)=>Number(v?.[k]||0);
export function readPdfLayout(items,pageNumber,width) {
 return (items||[]).filter(t=>clean(t?.str)).map(t=>({
  text:clean(t.str),x:coord(t.transform,4),y:coord(t.transform,5),
  width:Number(t.width||0),page:pageNumber,pageWidth:width
 })).sort((a,b)=>b.y-a.y||a.x-b.x);
}
export function buildPdfLines(items) {
 const lines=[];
 for(const token of items||[]) {
  const line=lines.find(l=>near(l.y,token.y,4.5));
  if(line){line.items.push(token);}
  else lines.push({y:token.y,items:[token]});
 }
 return lines.sort((a,b)=>b.y-a.y).map(l=>{
  l.items.sort((a,b)=>a.x-b.x);
  l.text=l.items.map(i=>i.text).join(" ");
  l.x=Math.min(...l.items.map(i=>i.x));
  return l;
 });
}
const pageText=p=>normalized((p.items||[]).map(i=>i.text).join(" "));
function divideScenarios(pages) {
 const boundary=pages.findIndex((page,index)=>index>0&&(
   /UTILIZE O PLANOGRAMA A SEGUIR/.test(pageText(page))
   ||(/PLANOGRAMA A SEGUIR/.test(pageText(page))&&/INFANTIS/.test(pageText(page)))
 ));
 if(boundary<0)return [{cenario:"PADRAO",pages}];
 return [
  {cenario:"INFANTIS_EM_OUTRO_LOCAL",pages:pages.slice(0,boundary)},
  {cenario:"SEM_INFANTIS_EM_OUTRO_LOCAL",pages:pages.slice(boundary)}
 ];
}
function parseShelf(line,previous) {
 const phrase=normalized(line);
 let match=phrase.match(/PRATELEIRA\s+(\d+)\s*\/\s*(\d+)/);
 if(match)return {modulo:"MÓDULO "+match[1],prateleira:"PRATELEIRA "+match[1]+"/"+match[2],posicao:match[2]};
 match=phrase.match(/(?:PRATELEIRA\s+)?(PONTA|MEIO)\s+([A-Z])(?:\s*[-–]\s*PRATELEIRA\s*(\d+))?/);
 if(match&&(phrase.includes("PRATELEIRA")||previous?.continuation)) {
  const level=match[3]||phrase.match(/PRATELEIRA\s+(\d+)/)?.[1]||null;
  if(!level)return {continuation:match[1]+" "+match[2]};
  return {modulo:match[1]+" "+match[2],prateleira:match[1]+" "+match[2]+" / PRATELEIRA "+level,posicao:level};
 }
 if(previous?.continuation&&/PRATELEIRA\s+\d+/.test(phrase)) {
  const level=phrase.match(/PRATELEIRA\s+(\d+)/)[1];
  return {modulo:previous.continuation,prateleira:previous.continuation+" / PRATELEIRA "+level,posicao:level};
 }
 return null;
}
function dimensionTokens(tokens,skuX,y,pageWidth){
 const out=[];
 for(const t of tokens){
  if(t.x<=skuX+65||!near(t.y,y,9))continue;
  if(!/^\d{1,3}(?:\s+\d{1,3}){0,2}$/.test(t.text))continue;
  const ns=t.text.split(/\s+/).map(Number);
  if(ns.length===1)out.push({x:t.x,n:ns[0]});
  else ns.forEach((n,j)=>out.push({x:t.x+j*Math.max(9,(t.width||30)/ns.length),n}));
 }
 out.sort((a,b)=>a.x-b.x);
 // Rightmost three numeric columns belong to Frentes / Empilhar / Fundo.
 const tail=out.slice(-3);
 if(tail.length!==3||tail.some(t=>t.n<1||t.n>150))return null;
 if(tail[0].x<pageWidth*.48||tail[1].x-tail[0].x<6||tail[2].x-tail[1].x<6)return null;
 return tail.map(t=>t.n);
}
export function parsePdfLayout(pages,filename="guia.pdf") {
 if(!Array.isArray(pages)||!pages.length)throw new Error("PDF sem páginas válidas.");
 const stripped=clean(filename).replace(/\.pdf$/i,"").replace(/\s*\(\d+\)$/,"");
 const category=stripped.replace(/_C\d{1,3}[-/]\d{2,4}(?:_G)?/i,"").replace(/[_-]+/g," ").slice(0,120);
 const version=filename.match(/C\d{1,3}[-/]\d{2,4}/i)?.[0].replace("-","/")||"CICLO_NAO_IDENTIFICADO";
 const outputs=[];
 for(const section of divideScenarios(pages)){
  const accepted=[],warnings=[],seenCoordinates=new Map(),slotCounts=new Map();
  let shelf=null,unrecognized=0,collapsedCopies=0;
  for(const page of section.pages){
   const tokens=page.items||[],width=page.width||600;
   const lines=buildPdfLines(tokens),headers=[];
   for(const line of lines){
    if(!/PRATELEIRA|PONTA|MEIO/i.test(line.text))continue;
    const parsed=parseShelf(line.text,headers[headers.length-1]?.shelf);
    if(parsed)headers.push({y:line.y,shelf:parsed});
   }
   const codes=tokens.filter(t=>SKU.test(t.text)&&t.x>width*.08&&t.x<width*.80).sort((a,b)=>b.y-a.y);
   for(let i=0;i<codes.length;i++){
    const token=codes[i];
    const dimensions=dimensionTokens(tokens,token.x,token.y,width);
    if(!dimensions){
      const partial=tokens.filter(t=>t.x>token.x+65&&near(t.y,token.y,9)&&/^\d{1,3}$/.test(t.text));
      if(partial.length>=2)warnings.push("Página "+(page.number||token.page)+", SKU "+token.text+": dimensões incompletas; revisar no guia.");
      continue;
    } // no inventar linha sem dimensões
    const closest=headers.filter(h=>h.y>=token.y-1&&h.shelf.modulo).sort((a,b)=>a.y-b.y)[0];
    if(closest)shelf=closest.shelf;
    if(!shelf?.modulo){warnings.push("Página "+(page.number||token.page)+", SKU "+token.text+": prateleira não reconhecida.");unrecognized++;continue;}
    const prev=i?codes[i-1].y:token.y+30;
    const next=i+1<codes.length?codes[i+1].y:token.y-30;
    const high=Math.min(token.y+17,(prev+token.y)/2+2);
    const low=Math.max(token.y-17,(next+token.y)/2-2);
    const description=tokens.filter(t=>t.x>token.x+24&&t.x<width*.75&&t.y>=low&&t.y<=high)
      .sort((a,b)=>b.y-a.y||a.x-b.x).map(t=>t.text).join(" ");
    const sku=token.text.toUpperCase();
    // Same SKU may legitimately occupy several physical rows/faces in a shelf.
    // Only identical text tokens at nearly the same PDF coordinates are extraction artifacts.
    const pageNumber=page.number||token.page;
    const pixelKey=pageNumber+"|"+sku;
    const coords=seenCoordinates.get(pixelKey)||[];
    if(coords.some(p=>near(p.x,token.x,2.5)&&near(p.y,token.y,2.5))){
      collapsedCopies++;continue;
    }
    coords.push({x:token.x,y:token.y});seenCoordinates.set(pixelKey,coords);
    const shelfKey=shelf.modulo+"|"+shelf.prateleira+"|"+shelf.posicao;
    const slot=(slotCounts.get(shelfKey)||0)+1;slotCounts.set(shelfKey,slot);
    accepted.push({sku,descricao:clean(description).slice(0,180),modulo:shelf.modulo,prateleira:shelf.prateleira,
      posicao:shelf.posicao+" · item "+slot,frentes:dimensions[0],empilhar:dimensions[1],fundo:dimensions[2],
      exposto:null,pagina:page.number||token.page,requerComposicao:/\b(COMB|COMBO|KIT)\b/i.test(description)});
   }
   for(const t of tokens){
    // Ordinary headings/commands (VERTIQUE, INCLUIR) are not special SKU codes.
    if((/^(?=.*\d)[A-Z][A-Z0-9]{6,22}$/.test(t.text)||/^(PROMO|COMBO|COMB|KIT)[A-Z0-9]{4,20}$/.test(t.text))&&!SKU.test(t.text)){
      if(dimensionTokens(tokens,t.x,t.y,width))
       warnings.push("Página "+(page.number||t.page)+": código especial "+t.text+" precisa de validação manual.");
    }
   }
  }
  if(!accepted.length)warnings.push("Nenhuma linha de tabela reconhecida. Confira se o PDF tem texto selecionável, dimensões e cabeçalhos de prateleira.");
  outputs.push({cenario:section.cenario,guide:accepted.length?normalizeGuide({nome:category,versao:version,cenario:section.cenario,itens:accepted}):null,
    warnings,pages:section.pages.length,unrecognized,collapsedCopies});
 }
 return outputs;
}
export async function extractPdfPlanograms(file){
 if(!file||!String(file.name).toLowerCase().endsWith(".pdf"))throw new Error("Selecione um PDF.");
 if(file.size>MAX_BYTES)throw new Error("PDF acima do limite de 24 MB.");
 let lib;
 try{lib=await import(/* @vite-ignore */ PDFJS_URL);}
 catch{throw new Error("Leitor PDF indisponível. Verifique a conexão e a política de segurança da página.");}
 lib.GlobalWorkerOptions.workerSrc=WORKER_URL;
 let doc;
 try{
  doc=await lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
  if(doc.numPages<1||doc.numPages>MAX_PAGES)throw new Error("PDF deve ter de 1 a "+MAX_PAGES+" páginas.");
  const pages=[];
  for(let n=1;n<=doc.numPages;n++){
   const page=await doc.getPage(n);const data=await page.getTextContent();
   pages.push({number:n,width:page.view[2]-page.view[0],items:readPdfLayout(data.items,n,page.view[2]-page.view[0])});
   page.cleanup();
  }
  return parsePdfLayout(pages,file.name);
 }finally{if(doc)await doc.destroy();}
}
