import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import vm from "node:vm";
const s=await readFile(new URL("../script.js",import.meta.url),"utf8");
const slice=(a,b)=>s.slice(s.indexOf("  async function "+a+"("),s.indexOf("  async function "+b+"("));
test("presence stamps shrink on timeout and resume exact same unconfirmed IDs",async()=>{
 const calls=[],progress=[];
 let first=true;
 const context=vm.createContext({
  supabaseDb:{from:()=>{let ids;return {update(){return this},eq(){return this},in(_key,values){ids=values;return this},select(){calls.push([...ids]);if(first){first=false;return {error:{code:"57014"}}}return {data:ids.map(id=>({id}))}}}}},
  runSupabaseRequestWithRetry:async(_name,operation)=>operation(),
  isSupabaseTransientNetworkError:()=>false,delay:async()=>{}
 });
 vm.runInContext(slice("stampStockImportPresence","updateStockRowsByIds"),context);
 const ids=Array.from({length:145},(_,i)=>String(i));
 await context.stampStockImportPresence(ids,"VDCG","CAPTACAO","batch",n=>progress.push(n));
 assert.deepEqual(calls[0],ids.slice(0,80));
 assert.deepEqual(calls.slice(1).flat(),ids);
 assert.equal(progress.at(-1),ids.length);
});
test("missing acknowledgement prevents advancing confirmation",async()=>{
 const reports=[];
 const ctx=vm.createContext({supabaseDb:{rpc:async()=>({data:1,error:null})},runSupabaseRequestWithRetry:async(_n,f)=>f(),delay:async()=>{}});
 vm.runInContext(slice("upsertStockImportPositions","clearBindingsForUnlocatedStockImport"),ctx);
 await assert.rejects(ctx.upsertStockImportPositions([{id:"a"},{id:"b"}],"VDCG","CAPTACAO","batch",p=>reports.push(p)),/não confirmou/);
 assert.equal(reports.length,0);
});
test("verify persisted source positions before absence-based changes",()=>{
 const body=slice("saveStockImportBatch","insertStockBatchWithFallback");
 assert.ok(body.indexOf("validated !== parsed.rows.length")<body.indexOf("var snapshotZeroPositions"));
 assert.ok(body.indexOf("validated !== parsed.rows.length")<body.indexOf("var deactivatedPositions"));
 assert.match(body,/captureSafety && importMode === "CARGA_COMPLETA" && \(!completeCapture \|\| parsed.rows.length < currentRows.length \* 0.9\)/);
 assert.match(body,/position.lastSeenBatchId === batchId && stockPositionComparable/);
 assert.match(body,/latest.request_id === requestId && latest.imported_by_id === batch.imported_by_id/);
 assert.match(body,/imported_rows: captureSafety \? confirmedRows/);
});

function captureHarness({failStamp=false,wrongVerification=false}={}) {
 let batch, serial=0, reads=0, failOnce=failStamp, corrupt=wrongVerification;
 const rows=new Map([
  ["1",{id:"a",codigoMaterial:"1",totalDisponivel:10,totalFisico:10,totalAlocado:0,active:true,lastSeenBatchId:"old"}],
  ["2",{id:"b",codigoMaterial:"2",totalDisponivel:8,totalFisico:8,totalAlocado:0,active:true,lastSeenBatchId:"old"}]
 ]);
 const events=[];
 function request() {
  let payload,filters={};
  const q={select(){return q},eq(k,v){filters[k]=v;return q},order(){return q},limit(){return q},
    update(p){payload=p;return q},then(resolve){if(payload){if(!batch||Object.entries(filters).some(([k,v])=>batch[k]!==v))return resolve({data:[],error:null});Object.assign(batch,payload);events.push({...payload});}return resolve({data:batch?[{...batch}]:[],error:null})}};
  return q;
 }
 const now=()=>new Date().toISOString();
 const ctx=vm.createContext({
  IS_CP_ALAMO:false,window:{crypto:globalThis.crypto,confirm:()=>false},TextEncoder,Map,Set,Uint8Array,Date,
  randomId:()=>`batch-${++serial}`,nowIso:now,activeWarehouseCode:()=>"VDCG",createIdempotencyKey:()=>"random",
  authState:{currentUser:{id:"operator",name:"Operador"}},stockState:{batches:[]},
  closeInterruptedStockImportBatches:async()=>0,supabaseDb:{from:request},
  insertStockBatchWithFallback:async b=>{batch={...b};return {error:null}},
  updateLocalStockBatchProgress:()=>{},setStatus:()=>{},updateRowWithSchemaFallback:async(_t,_k,_id,patch)=>Object.assign(batch,patch),
  fetchActiveStockPositions:async()=>{reads++;return [...rows.values()].map(p=>({...p,...(corrupt&&reads===2?{lastSeenBatchId:"wrong"}:{})}))},
  stockPositionOperationalKey:(_source,p)=>p.codigoMaterial,normalizeSkuKey:s=>s,normalizeSku:s=>s,
  stockImportSkuKeysWithoutLocation:()=>[],calculateStockRecordHash:r=>String(r.totalDisponivel),stockPositionChanged:(a,b)=>a.totalDisponivel!==b.totalDisponivel,
  stockPositionComparable:r=>String(r.totalDisponivel),toDbStockPosition:p=>p,unique:xs=>[...new Set(xs)],
  upsertStockImportPositions:async(incoming,_w,_s,id,cb)=>{for(const row of incoming){rows.set(row.codigoMaterial,{...row,lastSeenBatchId:row.lastSeenBatchId});events.push({write:row.codigoMaterial,qty:row.totalDisponivel});}if(cb)await cb({processed:incoming.length,total:incoming.length});},
  stampStockImportPresence:async(ids,_w,_s,id,cb)=>{if(failOnce){failOnce=false;throw Error("timeout")};for(const row of rows.values())if(ids.includes(row.id))row.lastSeenBatchId=id;if(cb)await cb(ids.length)},
  stockPositionLocation:()=>"",updateStockRowsByIds:async()=>events.push({deactivation:true}),
  syncBindingsFromLocatedStockImport:async()=>({synced:0,created:0,duplicatesRemoved:0,changedSkus:[]}),
  generateNegativeStockAlerts:async()=>0,stockSourceLabel:s=>s,stockImportModeLabel:m=>m,
  updateStockBatchMetrics:async(_id,m)=>{batch.status=m.status;events.push({completed:m.status})},
  formatSupabaseError:e=>e.message,recordPerformanceError:()=>{}
 });
 vm.runInContext(slice("saveStockImportBatch","insertStockBatchWithFallback"),ctx);
 const parsed={rows:[{codigoMaterial:"1",totalDisponivel:12,totalFisico:12,totalAlocado:0},{codigoMaterial:"2",totalDisponivel:8,totalFisico:8,totalAlocado:0}],errors:[],ignored:0};
 return {events,rows,get batch(){return batch},run: (input=parsed)=>ctx.saveStockImportBatch("CAPTACAO","stock.xlsx",JSON.parse(JSON.stringify(input)),"CARGA_COMPLETA"),parsed};
}
test("failure after a committed chunk records partial confirmation and same file resumes without writing it twice",async()=>{
 const h=captureHarness({failStamp:true});
 await assert.rejects(h.run(),/timeout/);
 const first=h.batch.id;
 assert.equal(h.batch.status,"FAILED");
 assert.equal(h.batch.imported_rows,1);
 assert.equal(h.rows.get("1").totalDisponivel,12);
 assert.equal(h.rows.get("2").totalDisponivel,8);
 await h.run();
 assert.equal(h.batch.id,first);
 assert.equal(h.batch.status,"COMPLETED");
 assert.equal(h.events.filter(e=>e.write==="1").length,1);
});
test("failed final confirmation does not permit any snapshot cleanup",async()=>{
 const h=captureHarness({wrongVerification:true});
 await assert.rejects(h.run(),/Validação incompleta/);
 assert.equal(h.batch.status,"FAILED");
 assert.ok(!h.events.some(e=>e.qty===0||e.deactivation||e.completed));
});
test("undersized snapshot preserves absent position and records partial mode",async()=>{
 const h=captureHarness();
 const result=await h.run({...h.parsed,rows:h.parsed.rows.slice(0,1)});
 assert.equal(result.importMode,"CARGA_PARCIAL");
 assert.equal(h.rows.get("2").totalDisponivel,8);
 assert.ok(!h.events.some(e=>e.qty===0||e.deactivation));
});
