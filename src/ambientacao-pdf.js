// Leitura de planogramas PDF feita no navegador, sem upload do arquivo.
// PDFs ilustrados têm tabelas e variantes; o resultado é sempre uma proposta
// que exige conferência humana antes de qualquer abastecimento.
import {normalizeGuide} from "./ambientacao-domain.js";

const PDFJS_URL="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
const WORKER_URL="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
const MAX_BYTES=24*1024*1024;
const MAX_PAGES=80;
const CODE=/^\d{4,7}[A-Z0-9]{0,5}$/i;
const clean=v=>String(v??"").replace(/\s+/g," ").trim();
const upper=v=>clean(v).toUpperCase();
const number=t=>/^\d{1,3}$/.test(clean(t))?Number(clean(t)):null;
const near=(a,b,eps=9)=>Math.abs(a-b)<=eps;

export function readPdfLayout(items,pageNumber,width){
  return items.filter(x=>x&&clean(x.str)).map(x=>({
    text:clean(x.str),x:Number(x.transform?.[4]||0),
    y:Number(x.transform?.[5]||0),page:pageNumber,width
  })).sort((a,b)=>b.y-a.y||a.x-b.x);
}
function pageText(page){return page.items.map(i=>i.text).join(" ").toUpperCase();}
function chooseSections(pages){
  const boundary=pages.findIndex((p,i)=>i>0&&/PLANOGRAMA A SEGUIR APENAS SE|NÃO ESTIVER\s+EXPONDO ITENS INFANTIS/.test(pageText(p)));
  if(boundary<0)return [{cenario:"PADRAO",pages}];
  return [
    {cenario:"INFANTIS_EM_OUTRO_LOCAL",pages:pages.slice(0,boundary)},
    {cenario:"SEM_INFANTIS_EM_OUTRO_LOCAL",pages:pages.slice(boundary)}
  ];
}
export function parsePdfLayout(pages,filename="guia.pdf"){
  if(!Array.isArray(pages)||!pages.length)throw new Error("PDF sem páginas válidas.");
  const names=clean(filename).replace(/\.pdf$/i,"").replace(/\s*\(\d+\)$/,"").replace(/_C\d{1,3}[-/]\d{2,4}(?:_G)?/i,"").replace(/[_-]+/g," ");
  const version=filename.match(/C\d{1,3}[-/]\d{2,4}/i)?.[0].replace("-","/")||"PDF_SEM_CICLO";
  const output=[];
  for(const section of chooseSections(pages)){
    const items=[],warnings=[],seen=new Set();
    let currentShelf="",lastPage=0;
    for(const page of section.pages){
      const list=page.items||[];
      const width=page.width||600;
      currentShelf="";lastPage=page.number||lastPage+1;
      // Prateleira em um mesmo guia pode repetir em páginas consecutivas.
      const headings=list.filter(x=>/PRATELEIRA\s+\d+\s*\/\s*\d+|PRATELEIRA\s+(?:PONTA|MEIO)\s+[A-Z]/i.test(x.text));
      const manualCodes=list.filter(x=>x.x>=width*.30&&x.x<=width*.40&&/^[A-Z][A-Z0-9]{5,20}$/.test(x.text)&&!CODE.test(x.text));
      for(const candidate of manualCodes){
        const dimensional=list.filter(x=>x.x>=width*.72&&near(x.y,candidate.y,8)&&number(x.text)!==null);
        if(dimensional.length>=3)warnings.push("Página "+lastPage+": código especial "+candidate.text+" requer conferência manual.");
      }
      const ordered=list.filter(x=>x.x>=width*.27&&x.x<=width*.50&&CODE.test(x.text));
      for(const skuToken of ordered){
        const sku=skuToken.text.toUpperCase();
        // A prateleira imediatamente anterior na página é a referência.
        const heading=headings.filter(h=>h.y>skuToken.y).sort((a,b)=>a.y-b.y)[0];
        if(heading)currentShelf=upper(heading.text);
        const shelfMatch=currentShelf.match(/PRATELEIRA\s*(\d+)\s*\/\s*(\d+)/);
        const shelfPonta=currentShelf.match(/PRATELEIRA\s*(PONTA|MEIO)\s*([A-Z])(?:\s*[-–]\s*PRATELEIRA\s*(\d+))?/);
        if(!shelfMatch&&!shelfPonta){warnings.push("Página "+lastPage+": localização não identificada para "+sku+".");continue;}
        const shelf=shelfMatch?shelfMatch[0]:"PRATELEIRA "+shelfPonta[1]+" "+shelfPonta[2]+" / "+(shelfPonta[3]||"?");
        const module=shelfMatch?"MÓDULO "+shelfMatch[1]:shelfPonta[1]+" "+shelfPonta[2];
        const position=shelfMatch?shelfMatch[2]:(shelfPonta[3]||"?");
        const values=list.filter(x=>x.x>=width*.72&&near(x.y,skuToken.y,8)&&number(x.text)!==null)
          .sort((a,b)=>a.x-b.x);
        const dims=values.map(x=>number(x.text)).slice(0,3);
        if(dims.length!==3||dims.some(n=>n<=0)){warnings.push("Página "+lastPage+", SKU "+sku+": dimensões incompletas ou inválidas.");continue;}
        const nearby=list.filter(x=>x.x>skuToken.x+25&&x.x<width*.75&&near(x.y,skuToken.y,12))
          .sort((a,b)=>b.y-a.y||a.x-b.x);
        const descricao=clean(nearby.map(x=>x.text).join(" ")).slice(0,180);
        const id=[module,shelf,position,sku].join("|");
        if(seen.has(id)){warnings.push("Página "+lastPage+", SKU "+sku+": posição repetida.");continue;}
        seen.add(id);
        items.push({sku,descricao,modulo:module,prateleira:shelf,posicao:position,
          frentes:dims[0],empilhar:dims[1],fundo:dims[2],exposto:null,pagina:lastPage});
      }
    }
    if(!items.length){warnings.push("Nenhum produto estruturado detectado neste cenário. O arquivo pode ser escaneado ou conter tabelas sem texto selecionável.");}
    output.push({cenario:section.cenario,guide:items.length?normalizeGuide({
      nome:names.slice(0,120),versao:version,cenario:section.cenario,itens:items
    }):null,warnings,pages:section.pages.length});
  }
  return output;
}
export async function extractPdfPlanograms(file){
  if(!file||!String(file.name).toLowerCase().endsWith(".pdf"))throw new Error("Selecione um PDF.");
  if(file.size>MAX_BYTES)throw new Error("PDF acima do limite de 24 MB.");
  let lib;
  try{
    // Dynamic import of the browser-only build (not the npm +esm wrapper).
    lib=await import(/* @vite-ignore */ PDFJS_URL);
  }catch{
    throw new Error("Não foi possível carregar o leitor de PDF. Verifique a internet ou o bloqueio da biblioteca PDF.js.");
  }
  lib.GlobalWorkerOptions.workerSrc=WORKER_URL;
  let doc;
  try{
    doc=await lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
    if(!doc.numPages||doc.numPages>MAX_PAGES)throw new Error("PDF deve ter de 1 a "+MAX_PAGES+" páginas.");
    const pages=[];
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i);
      const data=await page.getTextContent();
      pages.push({number:i,width:page.view[2]-page.view[0],items:readPdfLayout(data.items,i,page.view[2]-page.view[0])});
      page.cleanup();
    }
    return parsePdfLayout(pages,file.name);
  }finally{if(doc)await doc.destroy();}
}
