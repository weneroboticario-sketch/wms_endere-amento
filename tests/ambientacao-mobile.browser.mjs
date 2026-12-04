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
function crc32(bytes){
 let c=0xffffffff;
 for(const byte of bytes){c^=byte;for(let i=0;i<8;i++)c=(c&1)?(c>>>1)^0xedb88320:c>>>1;}
 return (c^0xffffffff)>>>0;
}
function zipStored(name,content){
 const nameBytes=Buffer.from(name),body=Buffer.from(content),crc=crc32(body);
 const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);
 local.writeUInt32LE(crc,14);local.writeUInt32LE(body.length,18);local.writeUInt32LE(body.length,22);
 local.writeUInt16LE(nameBytes.length,26);
 const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);
 central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(crc,16);
 central.writeUInt32LE(body.length,20);central.writeUInt32LE(body.length,24);
 central.writeUInt16LE(nameBytes.length,28);
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(1,8);
 end.writeUInt16LE(1,10);end.writeUInt32LE(central.length+nameBytes.length,12);
 end.writeUInt32LE(local.length+nameBytes.length+body.length,16);
 return Buffer.concat([local,nameBytes,body,central,nameBytes,end]);
}
try{
 const page=await browser.newPage({viewport:{width:390,height:880}}),errors=[];
 page.on("pageerror",e=>errors.push(e.message));
 page.on("console",m=>{if(m.type()==="error")errors.push("console: "+m.text());});
 page.on("requestfailed",r=>errors.push("request failed: "+r.url()+" "+r.failure()?.errorText));
 await page.goto("http://127.0.0.1:4213/tests/ambientacao-mobile.html");
 try{await page.waitForFunction(()=>window.ambientacaoFixture?.ready,null,{timeout:9000});}
 catch(e){
   console.error("Ambientacao fixture failure:",JSON.stringify({
    errors,
    state:await page.evaluate(()=>({fixture:window.ambientacaoFixture?.error||null,body:document.body.innerText.slice(0,1200)}))
   }));
   throw e;
 }
 const input=page.locator('input[data-ambientacao="current"]');
 assert.equal(await input.getAttribute("multiple"),"");
 assert.match(await input.getAttribute("accept"),/\.pdf,\.zip/);
 const csv=(name,sku)=>"nome;versao;cenario;sku;descricao;modulo;prateleira;posicao;capacidade;exposto\n"
  +name+";C17/26;PADRAO;"+sku+";Produto;M1;P1;A;12;0";
 await input.setInputFiles([
  {name:"cabelos.csv",mimeType:"text/csv",buffer:Buffer.from(csv("Cabelos","05009"))},
  {name:"eudora.csv",mimeType:"text/csv",buffer:Buffer.from(csv("Eudora","97365"))}
 ]);
 await page.waitForFunction(()=>document.querySelectorAll('[data-ambientacao="rows"] button[data-act="select"]').length===2);
 assert.equal(await page.locator('[data-ambientacao="rows"] button[data-act="select"]').count(),2);
 await page.locator('[data-ambientacao="filters"] button[data-filter="pendentes"]').click();
 assert.equal(await page.locator('[data-ambientacao="rows"] button[data-act="select"]').count(),2);
 // ZIP import supports a third guide without clearing existing PDFs or CSV guides.
 const zip=zipStored("perfumaria.csv",csv("Perfumaria","94479"));
 await input.setInputFiles([{name:"ambientacoes.zip",mimeType:"application/zip",buffer:zip}]);
 await page.waitForFunction(()=>document.querySelectorAll('[data-ambientacao="rows"] button[data-act="select"]').length===3);
 // Reimport as PDF and confirm the user-visible parsing pathway, not just a mocked parser.
 await input.setInputFiles([{name:"ERGB_20M_CABELOS-BOT_C17-26_G.pdf",mimeType:"application/pdf",buffer:miniPdf()}]);
 await page.waitForFunction(()=>document.querySelector('[data-ambientacao="status"]')?.textContent?.includes("guia(s) reconhecido(s)") ||
   document.querySelector('[data-ambientacao="status"]')?.textContent?.includes("Importação interrompida"),{timeout:25000});
 const actual=await page.locator('[data-ambientacao="rows"] button[data-act="select"]').count();
 assert.equal(actual,4,"PDF deveria acrescentar item a três guias já carregados");
 const matching=await page.locator('[data-ambientacao="rows"] button[data-act="select"]').filter({hasText:"57207"}).count();
 assert.equal(matching,1);
 // New browser session in the same VD must restore saved cycle without uploading any PDF.
 const second=await browser.newPage({viewport:{width:390,height:880}});
 const secondErrors=[];second.on("pageerror",e=>secondErrors.push(e.message));
 await second.goto("http://127.0.0.1:4213/tests/ambientacao-mobile.html?resume=1");
 await second.waitForFunction(()=>document.querySelector('[data-ambientacao="status"]')?.textContent?.includes("retomado automaticamente"));
 assert.equal(await second.locator('input[type="file"]').count(),1);
 assert.equal(await second.locator('input[type="file"]').isDisabled(),true);
 assert.equal(await second.locator('[data-ambientacao="rows"] button[data-act="select"]').count(),1);
 assert.match(await second.locator('[data-ambientacao="cycleSummary"]').innerText(),/Ciclo C17\/26/);
 assert.match(await second.locator('[data-ambientacao="files"]').textContent(),/ERGB_40M_CUIDADOS-BOT_C17-26_G.pdf/);
 assert.equal(await second.locator('[data-ambientacao="setup"]').evaluate(el=>el.open),false,"configuração deve iniciar recolhida no ciclo ativo");
 assert.equal(await second.locator('[data-ambientacao="rows"] button[data-act="select"]').count(),1);
 assert.equal(await second.locator('[data-ambientacao="detail"]').isHidden(),true,"detalhes devem iniciar ocultos");
 await second.locator('[data-ambientacao="search"]').fill("86888");
 assert.equal(await second.locator('[data-ambientacao="rows"] button[data-act="select"]').count(),1);
 await second.locator('[data-ambientacao="search"]').fill("sem resultado");
 assert.equal(await second.locator('[data-ambientacao="rows"] button[data-act="select"]').count(),0);
 await second.locator('[data-ambientacao="search"]').fill("");
 await second.locator('[data-ambientacao="rows"] button[data-act="select"]').first().click();
 assert.equal(await second.locator('[data-ambientacao="detail"]').isVisible(),true,"seleção deve abrir detalhes");
 await second.locator('[data-act="closeDetail"]').click();
 assert.equal(await second.locator('[data-ambientacao="detail"]').isHidden(),true,"detalhes devem recolher após fechar");
 assert.deepEqual(secondErrors,[]);
 await second.close();
 // Also verify desktop experience: no nine-column table, configuration collapsed,
 // cards visible, details only after a click and a two-column workflow on wide screens.
 const desktop=await browser.newPage({viewport:{width:1440,height:900}});
 await desktop.goto("http://127.0.0.1:4213/tests/ambientacao-mobile.html?resume=1");
 await desktop.waitForFunction(()=>document.querySelector('[data-ambientacao="status"]')?.textContent?.includes("retomado automaticamente"));
 assert.equal(await desktop.locator("table.ambientacao-table").count(),0);
 assert.equal(await desktop.locator(".ambientacao-item").count(),1);
 const singleColumn=await desktop.locator(".ambientacao-workgrid").evaluate(el=>el.ownerDocument.defaultView.getComputedStyle(el).gridTemplateColumns);
 assert.equal(singleColumn.split(" ").length,1,"the operational list must use full width until details are opened");
 assert.equal(await desktop.locator('[data-ambientacao="setup"]').evaluate(el=>el.open),false);
 await desktop.locator(".ambientacao-item").click();
 const cols=await desktop.locator(".ambientacao-workgrid").evaluate(el=>el.ownerDocument.defaultView.getComputedStyle(el).gridTemplateColumns);
 assert.ok(cols.split(" ").length>=2,"desktop needs a list/detail two-column layout");
 assert.equal(await desktop.locator('[data-ambientacao="detail"]').isVisible(),true);
 await desktop.close();
 assert.deepEqual(errors,[]);
 console.log("Ambientação: importação inicial e retomada automática do ciclo salvas sem novo PDF.");
}finally{await browser.close();}
