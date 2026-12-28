import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { isReplenishmentVisibleInActiveQueue, loadActiveReplenishmentPages } from "../src/replenishment.js";
import { reconcileReplenishmentSnapshot, advanceReplenishmentCursor } from "../src/replenishment-sync.js";

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const extraction = (start, end) => source.slice(source.indexOf(start), source.indexOf(end,source.indexOf(start)));
const functions = extraction("  async function performReplenishmentLoad(", "  function persistReplenishmentQueueCache(")
 + extraction("  async function refreshReplenishmentData(", "  async function refreshReplenishmentFallback(")
 + extraction("  function replenishmentQueueSyncState(", "  function prepareCompactReplenishment(");
function context(role="ADMINISTRADOR", fail=false) {
  const actor={id:"actor",role};
  const old={id:"old",warehouse_code:"VDCG",codigo_material:"49154",status:"SEM_ESTOQUE",updated_at:"2026-12-19T17:41:34Z",quantidade_atendida:0,quantidade_pendente:6,solicitado_por_id:"actor"};
  const newRow={id:"new",warehouse_code:"VDCG",codigo_material:"88888",status:"PENDENTE",updated_at:"2026-12-21T12:00:00Z",solicitado_por_id:"actor"};
  const state={requests:[],sync:null,syncFailure:false};
  const calls=[], statuses=[];
  function query(){
    const filters={}; let sort="";
    const q={select(){return q},eq(k,v){filters[k]=v;return q},neq(){return q},not(k,op,value){filters.active=value;return q},order(k){sort=k;return q},limit(){return q},gt(){return q},then(resolve){calls.push(filters);resolve(fail?{error:new Error("network unavailable")}:{data:sort==="updated_at"?[newRow]:[old,newRow]});}};
    return q;
  }
  const c=vm.createContext({IS_CP_ALAMO:false,authState:{currentUser:actor},replenishmentState:state,realtimeState:{},moduleLoadState:{replenishment:false},
    performance:{now:()=>0},activeWarehouseCode:()=>"VDCG",isSupabaseReady:()=>true,canUseNetwork:()=>true,canAccessScreen:()=>true,
    hydrateReplenishmentDataFromCache:async()=>false,queryWithDeadline:q=>q,supabaseDb:{from:query},replenishmentRequestSelectColumns:()=>"*",isReplenishmentVisibleInActiveQueue,
    loadActiveReplenishmentPages,reconcileReplenishmentSnapshot,advanceReplenishmentCursor,fromDbReplenishmentRequest:r=>({...r,warehouseCode:r.warehouse_code}),
    writeModuleCacheForWarehouse:async()=>{},recordPerformanceMetric(){},recordPerformanceError(){},isMissingTransferTableError:()=>false,isMissingColumnError:()=>false,
    formatSupabaseError:e=>e.message,getActiveScreenId:()=>"reposicao",setStatus:(id,msg,type)=>statuses.push({id,msg,type}),renderReplenishment(){},renderOperatorTasksAlert(){},
    displayReplenishmentStatus:s=>s,formatDateTime:s=>s,$:()=>null,Date});
  vm.runInContext(functions,c);
  c.loadReplenishmentData=()=>c.performReplenishmentLoad("VDCG");
  return {c,state,calls,statuses,old};
}
test("desktop and mobile get older unserved 49154 outside recent window, including attendant scoped load",async()=>{
  for(const role of ["ADMINISTRADOR","ATENDENTE"]){
    const {c,state,calls}=context(role);
    assert.equal(await c.refreshReplenishmentData(),true);
    const old=state.requests.find(r=>r.codigo_material==="49154");
    assert.equal(old.status,"SEM_ESTOQUE");
    assert.equal(old.quantidade_pendente,6);
    assert.equal(c.moduleLoadState.replenishment,true);
    assert.equal(state.syncFailure,false);
    assert.ok(state.sync.confirmedAt);
    if(role==="ATENDENTE")assert.equal(calls[1].solicitado_por_id,"actor");
  }
});
test("failed refresh never labels cached queue confirmed, and refresh can retry after initial failure",async()=>{
  const {c,state,statuses,old}=context("ADMINISTRADOR",true);
  state.requests=[{...old,warehouseCode:"VDCG"}]; state.sync={actor:c.authState.currentUser,warehouse:"VDCG",confirmedAt:Date.now(),activeAt:Date.now()};
  assert.equal(await c.refreshReplenishmentData(),false);
  assert.equal(state.requests.length,1);
  assert.equal(state.syncFailure,true);
  c.updateReplenishmentSyncIndicator();
  assert.equal(statuses.at(-1).type,"warning");
  assert.match(statuses.at(-1).msg,/Reconectando — somente consulta/);
});

test("a stalled device cache and unavailable optional history do not hide live orders", async () => {
  const {c,state} = context();
  c.hydrateReplenishmentDataFromCache = () => new Promise(() => {});
  c.queryWithDeadline = async () => { throw Error("history timeout"); };
  assert.equal(await c.refreshReplenishmentData(), true);
  assert.ok(state.requests.some(row => row.codigo_material === "88888" && row.status === "PENDENTE"));
  assert.equal(state.syncFailure, false);
});
