import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
import { queryWithDeadline } from "../src/auth.js";
import { primaryReplenishmentAction, replenishmentRowActionMarkup } from "../src/replenishment-operational-table.js";
test("mobile reads work without AbortSignal.timeout", async()=>{
  let signal;
  const platform={AbortController:globalThis.AbortController, setTimeout, clearTimeout};
  const result=await queryWithDeadline({abortSignal(s){signal=s;return Promise.resolve({data:"ok"});}},100,platform);
  assert.equal(result.data,"ok");
  assert.equal(signal.aborted,false);
});
test("legacy mobile deadline cancels stalled read and clears timer",async()=>{
  let signal;
  await assert.rejects(queryWithDeadline({abortSignal(s){signal=s;return new Promise(()=>{});}},10,{AbortController:globalThis.AbortController,setTimeout,clearTimeout}),/Tempo limite/);
  assert.equal(signal.aborted,true);
  await assert.rejects(queryWithDeadline(new Promise(()=>{}),10,{setTimeout,clearTimeout}),/Tempo limite/);
});
test("main individual actions remain accessible without bypassing status or permission",()=>{
  assert.deepEqual(primaryReplenishmentAction({status:"PENDENTE"},{canClaim:true}),{key:"claim",label:"Puxar pedido"});
  assert.equal(primaryReplenishmentAction({status:"PENDENTE"},{canClaim:true,future:true}),null);
  assert.equal(primaryReplenishmentAction({status:"SEPARADO",attendedQty:3},{canWork:false}),null);
  assert.equal(primaryReplenishmentAction({status:"SEPARADO",attendedQty:0},{canWork:true}),null);
  assert.equal(primaryReplenishmentAction({status:"SEM_ESTOQUE"},{canWork:true}),null);
  assert.equal(primaryReplenishmentAction({status:"SEPARADO",attendedQty:3},{canWork:true}).key,"complete");
  assert.equal(primaryReplenishmentAction({status:"EM_SEPARACAO"},{canWork:true}).key,"attend");
  const html=replenishmentRowActionMarkup("p1",{key:"claim",label:"Puxar pedido"},"detalhe");
  assert.match(html,/data-replenishment-claim="p1"/);
  assert.match(html,/aria-expanded="false"/);
  assert.match(html,/<tr class="replenishment-detail-row" id="replenishment-detail-p1" hidden>/);
});

test("first access remains locked until password and server confirmation succeed", async()=>{
  const source=readFileSync(new URL("../script.js",import.meta.url),"utf8");
  const start=source.indexOf("  async function enforceFirstPasswordChange(");
  const end=source.indexOf("  function bindSessionInactivityMonitor(",start);
  assert.ok(start>=0 && end>start);
  for(const mode of ["success","cancel","backend-error"]){
    const calls=[], user={mustChangePassword:true};
    const entry={password:"temporary-test-only",cleanup:()=>calls.push("cleanup")};
    const context=vm.createContext({IS_CP_ALAMO:false,supabaseDb:{},requestFirstPasswordChange:async()=>mode==="cancel"?null:entry,
      withLoginDeadline:fn=>fn(),changeOwnPassword:async()=>calls.push("password"),
      invokeUserAdministration:async()=>{calls.push("confirm");if(mode==="backend-error")throw new Error("network");},
      signOutAuthSession:async()=>calls.push("logout"),showLogin:()=>calls.push("login")});
    vm.runInContext(source.slice(start,end),context);
    assert.equal(await context.enforceFirstPasswordChange(user),mode==="success");
    assert.equal(user.mustChangePassword,mode!=="success");
    if(mode==="success")assert.deepEqual(calls,["password","confirm","cleanup"]);
    if(mode==="cancel")assert.deepEqual(calls,["logout","login"]);
    if(mode==="backend-error")assert.deepEqual(calls,["password","confirm","logout","login","cleanup"]);
  }
});
