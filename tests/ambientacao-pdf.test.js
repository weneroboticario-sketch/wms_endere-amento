import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {readPdfLayout,parsePdfLayout} from "../src/ambientacao-pdf.js";
import {createAmbientacaoPlan} from "../src/ambientacao-domain.js";
const W=595.32;
const fragment=(str,x,y)=>({str,transform:[1,0,0,1,x,y]});
function tablePage(pageNumber,sku="57207",head="PRATELEIRA 1/1",dims=["1","1","4"]){
  const fragments=[
    fragment(head,169,720),
    fragment(sku,199,696),
    fragment("AU.MIGOS PETS SHAMP 5/1 ADULTOS",254,703),
    fragment("400ML",254,691),
    fragment(dims[0],440,696),fragment(dims[1],491,696),fragment(dims[2],534,696)
  ];
  return {number:pageNumber,width:W,items:readPdfLayout(fragments,pageNumber,W)};
}
test("PDF planogram extracts product location, dimensions and unknown exposure",()=>{
 const result=parsePdfLayout([tablePage(3)],"ERGB_20M_CABELOS-BOT_C17-26_G (1).pdf");
 assert.equal(result.length,1);
 assert.equal(result[0].guide.itens.length,1);
 const row=result[0].guide.itens[0];
 assert.equal(row.sku,"57207");
 assert.equal(row.modulo,"MÓDULO 1");
 assert.equal(row.prateleira,"PRATELEIRA 1/1");
 assert.equal(row.capacidade,4);
 assert.equal(row.exposto,null);
 assert.match(row.descricao,/AU.MIGOS PETS/);
 assert.equal(result[0].guide.versao,"C17/26");
});
test("PDF cycles share a stable category name while keeping version distinct",()=>{
 const page=tablePage(3);
 const first=parsePdfLayout([page],"ERGB_20M_CABELOS-BOT_C17-26_G.pdf")[0].guide;
 const second=parsePdfLayout([page],"ERGB_20M_CABELOS-BOT_C18-26_G (1).pdf")[0].guide;
 assert.equal(first.nome,second.nome);
 assert.notEqual(first.versao,second.versao);
});
test("PDF with two mutually exclusive infant planograms yields two separate selectable scenarios",()=>{
 const page1={number:1,width:W,items:[{text:"UTILIZE O PRIMEIRO PLANOGRAMA",x:90,y:720}]};
 const page3=tablePage(3);
 const page7={number:7,width:W,items:[{text:"UTILIZE O PLANOGRAMA A SEGUIR APENAS SE",x:80,y:720}]};
 const page9=tablePage(9,"86658","PRATELEIRA 1/1",["2","1","6"]);
 const options=parsePdfLayout([page1,page3,page7,page9],"ERGB_20M_CABELOS-BOT_C17-26_G.pdf");
 assert.deepEqual(options.map(o=>o.cenario),["INFANTIS_EM_OUTRO_LOCAL","SEM_INFANTIS_EM_OUTRO_LOCAL"]);
 assert.deepEqual(options.map(o=>o.guide?.itens[0].sku),["57207","86658"]);
 assert.equal(createAmbientacaoPlan(options[1].guide,null)[0].retirada,null);
});
test("PDF missing dimensions does not invent available stock or product quantity",()=>{
 const incomplete=tablePage(3,"57207","PRATELEIRA 1/1",["1","1",""]);
 const result=parsePdfLayout([incomplete],"ERGB_20M_CABELOS-BOT_C17-26_G.pdf");
 assert.equal(result[0].guide,null);
 assert.ok(result[0].warnings.some(w=>w.includes("dimensões")));
});
test("UI offers PDF input on both slots and does not write stock",async()=>{
 const view=await readFile(new URL("../src/ambientacao-view.js",import.meta.url),"utf8");
 assert.equal(view.match(/type="file" multiple/g)?.length,2);
 assert.match(view,/\.pdf,\.zip,\.csv,\.json/);
 assert.match(view,/extractPdfPlanograms/);
 assert.doesNotMatch(view,/\.insert\(|\.upsert\(|\.update\(|\.delete\(|\.rpc\(/);
});

test("PDF.js worker is compatible with the WMS Content Security Policy and Trusted Types",async()=>{
 const [security,vercel,pdf]=await Promise.all(["../src/utils.js","../vercel.json","../src/ambientacao-pdf.js"].map(p=>readFile(new URL(p,import.meta.url),"utf8")));
 const csp=JSON.parse(vercel).headers.find(x=>x.source==="/(.*)").headers.find(x=>x.key==="Content-Security-Policy").value;
 assert.match(csp,/script-src[^;]+https:\/\/cdn\.jsdelivr\.net/);
 assert.match(csp,/worker-src[^;]+blob:/);
 assert.match(pdf,/https:\/\/cdn\.jsdelivr\.net\/npm\/pdfjs-dist@4\.10\.38\/build\/pdf\.min\.mjs/);
 assert.match(security,/url\.protocol==="blob:"/);
 assert.match(security,/pdfjs-dist@4\.10\.38\/build\/pdf\.worker\.min\.mjs/);
});

test("non-numeric promotional pack identifiers are flagged for manual review",()=>{
 const pg=tablePage(3);
 pg.items.push({text:"PROMOPCKMATCH",x:199,y:680});
 pg.items.push({text:"1",x:440,y:680},{text:"1",x:491,y:680},{text:"4",x:534,y:680});
 const parsed=parsePdfLayout([pg],"ERGB_20M_CABELOS-BOT_C17-26_G.pdf")[0];
 assert.equal(parsed.guide.itens.length,1);
 assert.ok(parsed.warnings.some(w=>w.includes("PROMOPCKMATCH")));
});

test("planogram PDF identifies text chunks split across header elements",()=>{
 const pg=tablePage(3);
 pg.items=pg.items.filter(x=>x.text!=="PRATELEIRA 1/1");
 pg.items.push({text:"PRATELEIRA",x:169,y:720},{text:"1/1",x:235,y:720});
 const result=parsePdfLayout([pg],"ERGB_20M_CABELOS-BOT_C17-26_G.pdf");
 assert.equal(result[0].guide.itens[0].sku,"57207");
 assert.equal(result[0].guide.itens[0].prateleira,"PRATELEIRA 1/1");
});
test("PDF reading is independent of a fixed SKU column position",()=>{
 const pg=tablePage(3);
 for(const t of pg.items){if(t.x>=199&&t.x<230)t.x=95;}
 const result=parsePdfLayout([pg],"ERGB_40M_SIAGE-BOT_C17-26_G.pdf");
 assert.equal(result[0].guide.itens[0].sku,"57207");
});


test("same SKU at distinct physical points is preserved without a duplicate warning",()=>{
 const tokens=[
  fragment("PRATELEIRA 1/1",169,760),
  fragment("86888",199,740),fragment("Produto A",254,742),
  fragment("1",440,740),fragment("1",491,740),fragment("4",534,740),
  fragment("86888",199,715),fragment("Produto A",254,717),
  fragment("1",440,715),fragment("1",491,715),fragment("3",534,715)
 ];
 const pg={number:2,width:W,items:readPdfLayout(tokens,2,W)};
 const o=parsePdfLayout([pg],"ERGB_40M_CUIDADOS-BOT_C17-26_G.pdf")[0];
 assert.equal(o.guide.itens.length,2);
 assert.equal(o.guide.itens[0].sku,"86888");
 assert.notEqual(o.guide.itens[0].posicao,o.guide.itens[1].posicao);
 assert.equal(o.warnings.filter(w=>/repetido/i.test(w)).length,0);
});
test("identical duplicated PDF text coordinates are collapsed without a false duplicate alert",()=>{
 const tokens=[
  fragment("PRATELEIRA 1/1",169,760),
  fragment("86890",199,740),fragment("86890",199,740),
  fragment("Produto B",254,742),fragment("1",440,740),fragment("1",491,740),fragment("4",534,740)
 ];
 const o=parsePdfLayout([{number:2,width:W,items:readPdfLayout(tokens,2,W)}],"ERGB_40M_CUIDADOS-BOT_C17-26_G.pdf")[0];
 assert.equal(o.guide.itens.length,1);
 assert.equal(o.collapsedCopies,1);
});
test("ordinary instructions like VERTIQUE and INCLUIR never become special-code warnings",()=>{
 const pg=tablePage(2);
 pg.items.push({text:"VERTIQUE",x:199,y:681});
 pg.items.push({text:"INCLUIR",x:199,y:662});
 pg.items.push(...[440,491,534].flatMap(x=>[{text:"1",x,y:681},{text:"1",x,y:662}]));
 const o=parsePdfLayout([pg],"ERGB_40M_CUIDADOS-BOT_C17-26_G.pdf")[0];
 assert.equal(o.warnings.filter(w=>/VERTIQUE|INCLUIR/.test(w)).length,0);
});
