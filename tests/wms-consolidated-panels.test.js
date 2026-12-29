import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html=readFileSync(new URL("../index.html",import.meta.url),"utf8");
const app=readFileSync(new URL("../script.js",import.meta.url),"utf8");
const assisted=readFileSync(new URL("../src/whatsapp-assisted-live.js",import.meta.url),"utf8");

test("painéis de recebimento legados não têm abas, montagens ou secções no app",()=>{
  for(const name of ["inboundReceiptsSection","inboundHistorySection","inboundReceiptRoot"]){
    assert.doesNotMatch(html,new RegExp(name));
    assert.doesNotMatch(app,new RegExp(name));
  }
  assert.doesNotMatch(app,/mountInboundReceipts|renderInboundReceipts|inboundReceiptsController/);
  assert.match(html,/data-transfer-tab="finalizedTransfersSection"/);
  assert.match(html,/id="finalizedTransferRows"/);
  assert.match(html,/id="transferWorkSection"/);
});
test("solicitações importadas existem somente em Pedidos de Reposição, protegidas e recolhidas",()=>{
  assert.equal((html.match(/id="assistedReplenishmentDetails"/g)||[]).length,1);
  assert.match(html,/<details[^>]*id="assistedReplenishmentDetails"[^>]*hidden>/);
  assert.match(html,/id="assistedReplenishmentPanel"/);
  assert.equal((app.match(/renderWhatsAppAssistedReview\(/g)||[]).length,1);
  const replenishmentRender = app.slice(app.indexOf("  function renderReplenishment()"), app.indexOf("  function replenishmentQueueSyncState("));
  assert.match(replenishmentRender,/renderAssistedReplenishment\(\);/);
  assert.match(app,/details\.hidden = !whatsappAssistedEnabled \|\| !allowed/);
  assert.match(app,/if \(details\.open\) renderWhatsAppAssistedReview\(root, whatsappAssistedContext\(\)\)/);
  assert.doesNotMatch(app,/renderWhatsAppAssistedReview\(\$\("myTransfersSection"\)/);
  assert.doesNotMatch(app,/renderWhatsAppAssistedReview\(\$\("taskCenterSection"\)/);
  assert.match(assisted,/Solicitações importadas de abastecimento/);
  assert.match(app,/whatsappAssistedContext\(\)/);
  assert.match(app,/loadTaskCenterData\(\{ force: true \}\)/);
});
test("histórico e tarefas permanecem funcionais e sem atalhos removidos",()=>{
  assert.match(html,/id="taskCenterReplenishmentHistory"/);
  assert.match(html,/id="taskCenterRows"/);
  assert.match(html,/id="taskCenterCreateForm"/);
  assert.match(html,/id="taskCenterHistoryRows"/);
  assert.match(html,/id="replenishmentList"/);
  assert.match(html,/id="myTransfersList"/);
  assert.match(app,/createReplenishmentHistoryController/);
  assert.match(app,/replenishmentHistoryController\.show\(\)/);
  assert.match(app,/renderOperatorTasksAlert\(\)/);
});

test("tarefas de reposicao e importadas usam fila propria sem perder referencias",()=>{
  assert.match(app,/function isTaskVisibleInManagement\(task\)/);
  assert.match(app,/task\.referenceType === "REPOSICAO"/);
  assert.match(app,/task\.referenceType === "WHATSAPP_ITEM"/);
  assert.match(app,/filterTaskCenterList\(getTaskCenterBaseListForView\(\), filters\)\.filter\(isTaskVisibleInManagement\)/);
  assert.match(app,/renderOperatorTasksAlert\(\)/);
  assert.match(app,/\.from\("operacao_tarefas"\)/);
  assert.match(app,/function renderAssistedReplenishment\(\)/);
});
