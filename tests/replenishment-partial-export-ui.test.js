import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
import {primaryReplenishmentAction, replenishmentRowActionMarkup} from "../src/replenishment-operational-table.js";
import {buildReplenishmentExportRows} from "../src/replenishment-export.js";

const source=await readFile(new URL("../script.js",import.meta.url),"utf8");
const extract=name=>source.match(new RegExp("  async function "+name+"\\([^]*?\\n  }"))[0];
function simulate({sku="84214",requested=8,attended=6,answers=["0","Não tem"],confirm=true,cp=false,action="replenishmentAttend"}={}) {
  const row={id:sku,status:"ATENDIDO_PARCIAL",requestedQty:requested,attendedQty:attended,pendingQty:requested-attended,observacao:"Não tem",updatedAt:"revision",createdAt:"2026-12-24T19:00:00Z"};
  const calls=[],errors=[],prompts=[];
  const ctx=vm.createContext({
    IS_CP_ALAMO:cp,authState:{currentUser:{id:"igor-synthetic",name:"Igor teste"}},getReplenishmentById:()=>row,
    formatQty:String,normalizeText:x=>String(x||"").trim(),nowIso:()=>"2026-12-24T20:00:00Z",isAttendant:()=>false,
    requireConfirmedReplenishmentQueue:()=>true,beginTransferAction:()=>true,endTransferAction:()=>{},
    renderReplenishmentRealtimeViews:()=>{},refreshReplenishmentData:async()=>{},updateReplenishmentSyncIndicator:()=>{},
    invalidateReplenishmentQueueSync:()=>{},replenishmentQueueSyncState:()=>"confirmed",showToast:()=>{},setStatus:(...args)=>errors.push(args),formatSupabaseError:e=>e.message,
    window:{prompt:(msg,defaultValue)=>{prompts.push({msg,defaultValue});return answers.shift()??null;},confirm:()=>confirm},
    updateReplenishmentRow:async(id,patch)=>{calls.push(["complete",id,patch]);Object.assign(row,patch);return row;},
    updateReplenishmentQuantity:async(...args)=>{calls.push(["attend",...args]);}
  });
  vm.runInContext(extract("handleReplenishmentActionClick"),ctx);
  vm.runInContext(extract("completeReplenishmentRequest"),ctx);
  const button={dataset:{[action]:sku},matches:()=>false,hasAttribute:()=>false};
  return {row,calls,errors,prompts,run:()=>ctx.handleReplenishmentActionClick({target:{closest:()=>button}})};
}
test("WMS partial action is visible immediately, legacy CP and permission cases unchanged",()=>{
 const row={id:"x",status:"ATENDIDO_PARCIAL",attendedQty:6,requestedQty:8};
 const action=primaryReplenishmentAction(row,{canWork:true,allowPartialCompletion:true});
 assert.deepEqual(action,{key:"complete",label:"Concluir parcial"});
 assert.match(replenishmentRowActionMarkup("x",action,"Atender mais"),/data-replenishment-complete="x">Concluir parcial/);
 assert.deepEqual(primaryReplenishmentAction(row,{canWork:true}),{key:"attend",label:"Atender"});
 assert.equal(primaryReplenishmentAction(row,{canWork:false,allowPartialCompletion:true}),null);
 assert.equal(primaryReplenishmentAction(row,{canWork:true,allowPartialCompletion:true,future:true}),null);
 assert.deepEqual(primaryReplenishmentAction({...row,status:"SEPARADO",attendedQty:8},{canWork:true,allowPartialCompletion:true}),{key:"complete",label:"Concluir"});
});
test("actual zero-additional flow concludes 6 and 4, not requested 8 and 5; no duplicate exports",async()=>{
 const a=simulate(),b=simulate({sku:"90310",requested:5,attended:4,answers:["0","Não encontrado"]});
 await a.run();await b.run();
 for(const f of [a,b]){
   assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],"complete");assert.equal(f.row.status,"CONCLUIDO");assert.equal(f.row.pendingQty,0);assert.equal(f.row.completedById,"igor-synthetic");assert.ok(f.row.partialCompletionReason);assert.equal(f.errors.length,0);
 }
 const records=[a,b].map(f=>({id:f.row.id,warehouse_code:"VDCG",codigo_material:f.row.id,status:f.row.status,quantidade_atendida:f.row.attendedQty}));
 assert.deepEqual(buildReplenishmentExportRows([...records,...records,{...records[0],id:"old",export_batch_id:"already-exported",quantidade_atendida:2}],"VDCG"),[["84214",6],["90310",4]]);
});
test("cancel, missing reason, empty quantity and unchanged CP flow",async()=>{
 for(const opts of [{confirm:false},{answers:["0",""]},{answers:[""]},{answers:["0",null]}]){
  const f=simulate(opts);await f.run();assert.equal(f.calls.length,0);assert.equal(f.row.status,"ATENDIDO_PARCIAL");
 }
 const cp=simulate({cp:true});await cp.run();assert.equal(cp.calls[0][0],"attend");
 const more=simulate({answers:["2"]});await more.run();assert.equal(more.calls[0][0],"attend");assert.equal(more.calls[0][2],2);
});
test("direct partial completion pre-fills the saved reason and preserves attended quantity",async()=>{
 const f=simulate({action:"replenishmentComplete",answers:["Não tem"]});await f.run();
 assert.equal(f.prompts[0].defaultValue,"Não tem");assert.equal(f.row.status,"CONCLUIDO");assert.equal(f.row.attendedQty,6);assert.equal(f.row.partialCompletionReason,"Não tem");
});
