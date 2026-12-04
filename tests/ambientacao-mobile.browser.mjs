import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright");
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
function miniPdf(){
 const stream=[
  "BT /F1 12 Tf 169 720 Td (PRATELEIRA 1/1) Tj ET",
  "BT /F1 10 Tf 199 696 Td (57207) Tj ET",
  "BT /F1 10 Tf 254 703 Td (AU.MIGOS PETS SHAMP ADULTOS) Tj ET",
  "BT /F1 10 Tf 440 696 Td (1) Tj ET",
  "BT /F1 10 Tf 491 696 Td (1) Tj ET",
  "BT /F1 10 Tf 534 696 Td (4) Tj ET"
 ].join("\n");
 let pdf="%PDF-1.4\n",offsets=[0];
 const obj=(n,body)=>{offsets.push(Buffer.byteLength(pdf));pdf+=n+" 0 obj\n"+body+"\nendobj\n";};
 obj(1,"<< /Type /Catalog /Pages 2 0 R >>");
 obj(2,"<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
 obj(3,"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>");
 obj(4,"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
 obj(5,"<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"\nendstream");
 const xref=Buffer.byteLength(pdf);
 pdf+="xref\n0 6\n0000000000 65535 f \n";
 for(let i=1;i<6;i++)pdf+=String(offsets[i]).padStart(10,"0")+" 00000 n \n";
 pdf+="trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
 return Buffer.from(pdf,"utf8");
}
try{
 const page=await browser.newPage({viewport:{width:390,height:880}}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto("http://127.0.0.1:4213/tests/ambientacao-mobile.html");
 await page.waitForFunction(()=>window.ambientacaoFixture?.ready);
 const input=page.locator('input[data-ambientacao="current"]');
 assert.equal(await input.getAttribute("multiple"),"");
 assert.match(await input.getAttribute("accept"),/\.pdf,\.zip/);
 const csv=(name,sku)=>"nome;versao;cenario;sku;descricao;modulo;prateleira;posicao;capacidade;exposto\n"
  +name+";C17/26;PADRAO;"+sku+";Produto;M1;P1;A;12;0";
 await input.setInputFiles([
  {name:"cabelos.csv",mimeType:"text/csv",buffer:Buffer.from(csv("Cabelos","05009"))},
  {name:"eudora.csv",mimeType:"text/csv",buffer:Buffer.from(csv("Eudora","97365"))}
 ]);
 await page.waitForFunction(()=>document.querySelectorAll('[data-ambientacao="rows"] tr').length===2);
 assert.equal(await page.locator('[data-ambientacao="rows"] tr').count(),2);
 await page.locator('[data-ambientacao="filters"] button[data-filter="pendentes"]').click();
 assert.equal(await page.locator('[data-ambientacao="rows"] tr').count(),2);
 // Reimport as PDF and confirm the user-visible parsing pathway, not just a mocked parser.
 await input.setInputFiles([{name:"ERGB_20M_CABELOS-BOT_C17-26_G.pdf",mimeType:"application/pdf",buffer:miniPdf()}]);
 await page.waitForFunction(()=>document.querySelector('[data-ambientacao="status"]')?.textContent?.includes("guia(s) reconhecido(s)") ||
   document.querySelector('[data-ambientacao="status"]')?.textContent?.includes("Importação interrompida"),{timeout:25000});
 const actual=await page.locator('[data-ambientacao="rows"] tr').count();
 assert.equal(actual,3,"PDF de planograma deveria adicionar linha a dois guias já carregados");
 const matching=await page.locator('[data-ambientacao="rows"] tr').filter({hasText:"57207"}).count();
 assert.equal(matching,1);
 assert.deepEqual(errors,[]);
 console.log("Ambientação: múltiplos arquivos, PDF real e vista mobile validados.");
}finally{await browser.close();}
