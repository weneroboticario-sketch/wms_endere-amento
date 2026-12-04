import assert from "node:assert/strict";
import {Buffer} from "node:buffer";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright");
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
const page=await browser.newPage({acceptDownloads:true,viewport:{width:1440,height:900}}),errors=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("console",msg=>{if(msg.type()==="error")errors.push("console: "+msg.text());});
const waitForText=async text=>page.waitForFunction(value=>document.querySelector('[data-ambientacao="status"]')?.textContent?.includes(value),text,{timeout:10000});
const file=(name,sku)=>({name:name+".csv",mimeType:"text/csv",buffer:Buffer.from(
 "nome;versao;cenario;sku;descricao;modulo;prateleira;posicao;capacidade;exposto\n"
 +name+";C17/26;PADRAO;"+sku+";Produto "+sku+";M1;P1;A;12;2","utf8")});
const state=()=>page.evaluate(()=>window.ambientacaoFixture.getState());
try{
 await page.goto("http://127.0.0.1:4213/tests/ambientacao-mobile.html?buttons=1");
 await page.waitForFunction(()=>window.ambientacaoFixture?.ready);
 const config=page.locator('[data-ambientacao="setup"]');
 await config.evaluate(el=>el.open=true);
 const input=page.locator('input[data-ambientacao="current"]');
 assert.equal(await page.locator('[data-act="create"]').isDisabled(),true);
 assert.equal(await page.locator('[data-act="save"]').isDisabled(),true);
 await input.setInputFiles([file("Cabelos","05009"),file("Eudora","97365")]);
 try{await page.waitForFunction(()=>document.querySelectorAll('.ambientacao-item').length===2,null,{timeout:9000});}
 catch(err){
  console.error("Ambientacao buttons import debug",await page.evaluate(()=>({
   count:document.querySelectorAll('.ambientacao-item').length,
   status:document.querySelector('[data-ambientacao="status"]')?.textContent,
   files:document.querySelector('[data-ambientacao="files"]')?.textContent?.slice(0,1200),
   body:document.body.innerText.slice(0,1500)
  })),errors);
  throw err;
 }
 assert.equal(await page.locator('[data-act="create"]').isEnabled(),true);
 // Remove an imported guide and add it again.
 await page.locator('[data-ambientacao="files"] [data-act="remove"]').last().click();
 assert.equal(await page.locator(".ambientacao-item").count(),1);
 await input.setInputFiles([file("Eudora","97365")]);
 await page.waitForFunction(()=>document.querySelectorAll('.ambientacao-item').length===2);
 const download=page.waitForEvent("download");
 await page.locator('[data-act="download"]').click();
 assert.match((await download).suggestedFilename(),/ambientacao.*\.csv/);
 // The cycle is activated once; saves must go to the simulated server.
 await page.locator('[data-act="create"]').click();
 await waitForText("Ciclo ativado e salvo");
 assert.equal((await state()).creates,1);
 assert.equal(await input.isDisabled(),true);
 assert.equal(await page.locator('[data-act="clear"]').isDisabled(),true);
 assert.equal(await config.evaluate(el=>el.open),false);
 assert.equal(await page.locator('[data-act="stock"]').isEnabled(),true);
 await page.locator('[data-act="stock"]').click();
 await waitForText("consultados e salvos");
 const snapshot=await state();
 assert.ok(snapshot.updates>=1,"stock refresh must persist");
 const product=snapshot.mockPlan.rows.find(r=>r.sku==="05009");
 assert.equal(product.captacao,10);
 assert.equal(product.retirada,10);
 assert.equal(product.loja,2);
 // Search/filter, select, assign, scan, organize, verify, approve.
 await page.locator('[data-ambientacao="search"]').fill("05009");
 assert.equal(await page.locator(".ambientacao-item").count(),1);
 await page.locator(".ambientacao-item").click();
 await page.locator(".ambientacao-extra summary").click();
 await page.locator('[data-detail="assignee"]').fill("Equipe estoque");
 await page.locator('[data-action="ATRIBUIR"]').click();
 await waitForText("ATRIBUIR");
 await page.locator('[data-detail="scan"]').fill("05009");
 await page.locator('[data-action="SEPARAR"]').click();
 await waitForText("SEPARAR");
 await page.locator('[data-detail="scan"]').fill("05009");
 await page.locator('[data-action="ORGANIZAR"]').click();
 await waitForText("ORGANIZAR");
 await page.locator('[data-action="CONFERIR"]').click();
 await waitForText("CONFERIR");
 await page.locator('[data-action="APROVAR"]').click();
 await waitForText("APROVAR");
 assert.equal((await state()).mockPlan.rows.find(r=>r.sku==="05009").status,"APROVADO");
 // Exception and leadership resolution use the same persisted workflow.
 await page.locator('[data-ambientacao="search"]').fill("97365");
 await page.locator(".ambientacao-item").click();
 await page.locator(".ambientacao-extra summary").click();
 await page.locator('[data-detail="reason"]').fill("Divergência real do guia");
 await page.locator('[data-action="EXCECAO"]').click();
 await waitForText("EXCECAO");
 assert.equal((await state()).mockPlan.rows.find(r=>r.sku==="97365").status,"EXCECAO");
 await page.locator('[data-action="RESOLVER"]').click();
 await waitForText("RESOLVER");
 assert.equal((await state()).mockPlan.rows.find(r=>r.sku==="97365").status,"PENDENTE");
 await page.locator(".ambientacao-extra summary").click();
 await page.locator('[data-detail="reason"]').fill("Aguardando conferência física");
 await page.locator('[data-action="EXCECAO"]').click();
 await waitForText("EXCECAO");
 // Manual save, list refresh, reopen saved cycle and close it.
 await config.evaluate(el=>el.open=true);
 await page.locator('[data-act="save"]').click();
 await waitForText("Progresso salvo");
 await page.locator('[data-act="refreshPlans"]').click();
 await waitForText("Planos atualizados");
 await page.locator('[data-ambientacao="savedPlans"]').selectOption((await state()).mockPlan.id);
 await page.locator('[data-act="load"]').click();
 await waitForText("retomado automaticamente");
 await config.evaluate(el=>el.open=true);
 await page.locator('[data-act="finish"]').click();
 await waitForText("Ambientação concluída");
 assert.equal((await state()).mockPlan.status,"CONCLUIDA");
 assert.equal(await page.locator('[data-act="stock"]').isDisabled(),true);
 assert.equal(await page.locator('[data-act="clear"]').isEnabled(),true);
 await page.locator('[data-act="clear"]').click();
 await waitForText("Rascunho local limpo");
 assert.deepEqual(errors,[]);
 console.log("PASS: import, remove, CSV, cycle activation, balances persistence, search, assignment, scan, organization, verify, approve, exception, resolve, save, list, load, finish and clear");
}finally{await browser.close();}
