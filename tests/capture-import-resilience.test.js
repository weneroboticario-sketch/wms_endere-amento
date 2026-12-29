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
 assert.match(body,/var unsafeIgnored = parsed.ignored - safeDuplicates/);
 assert.match(body,/captureSafety && \(parsed.errors.length !== 0 \|\| unsafeIgnored !== 0\)/);
 assert.doesNotMatch(body,/parsed.rows.length < currentRows.length \* 0.9/);
 assert.match(body,/position.lastSeenBatchId === batchId && stockPositionComparable/);
 assert.match(body,/latest.request_id === requestId && latest.imported_by_id === batch.imported_by_id/);
 assert.match(body,/imported_rows: captureSafety \? confirmedRows/);
});

export function captureHarness({failStamp=false,failStampAt=0,wrongVerification=false,initialRows=null}={}) {
 let batch, serial=0, reads=0, failOnce=failStamp || failStampAt>0, corrupt=wrongVerification;
 const rows=new Map(initialRows || [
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
  normalizeText:v=>String(v??"").trim(),normalizeHeader:v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,""),normalizeDecimalForCompare:v=>Number(v||0).toFixed(4),toDbStockPosition:p=>p,unique:xs=>[...new Set(xs)],
  upsertStockImportPositions:async(incoming,_w,_s,id,cb)=>{for(const row of incoming){rows.set(row.codigoMaterial,{...row,lastSeenBatchId:row.lastSeenBatchId});events.push({write:row.codigoMaterial,qty:row.totalDisponivel});}if(cb)await cb({processed:incoming.length,total:incoming.length});},
  stampStockImportPresence:async(ids,_w,_s,id,cb)=>{
    const byId=new Map([...rows.values()].map(row=>[row.id,row]));
    const done=failOnce?Math.min(failStampAt,ids.length):ids.length;
    for(let n=0;n<done;n++)byId.get(ids[n]).lastSeenBatchId=id;
    if(cb && done)await cb(done);
    if(failOnce){failOnce=false;throw Error("timeout");}
  },
  stockPositionLocation:()=>"",updateStockRowsByIds:async()=>events.push({deactivation:true}),
  syncBindingsFromLocatedStockImport:async()=>({synced:0,created:0,duplicatesRemoved:0,changedSkus:[]}),
  generateNegativeStockAlerts:async(_w,_s,_id,_now,verified)=>{events.push({alertInputCount:verified?.length??null});return 0},stockSourceLabel:s=>s,stockImportModeLabel:m=>m,
  updateStockBatchMetrics:async(_id,m)=>{batch.status=m.status;events.push({completed:m.status})},
  formatSupabaseError:e=>e.message,recordPerformanceError:()=>{}
 });
 vm.runInContext(s.match(/  function stockPositionComparable\([^]*?\n  }/)[0],ctx);
 vm.runInContext(slice("saveStockImportBatch","insertStockBatchWithFallback"),ctx);
 const parsed={rows:[{codigoMaterial:"1",totalDisponivel:12,totalFisico:12,totalAlocado:0,semLocalizacao:true},{codigoMaterial:"2",totalDisponivel:8,totalFisico:8,totalAlocado:0,semLocalizacao:true}],errors:[],ignored:0};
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
test("snapshot compacto não confirmado cancela sem gravar saldos nem converter o modo",async()=>{
 const h=captureHarness();
 const rows=h.parsed.rows.slice(0,1).map(row=>({...row,semLocalizacao:true}));
 await assert.rejects(h.run({...h.parsed,rows}),/Importação cancelada/);
 assert.equal(h.batch.status,"FAILED");
 assert.equal(h.rows.get("1").totalDisponivel,10);
 assert.equal(h.rows.get("2").totalDisponivel,8);
 assert.ok(!h.events.some(e=>e.write||e.deactivation));
});

test("32,941-position capture safely resumes after thousands of persisted stamps",async()=>{
 const input=Array.from({length:32941},(_,i)=>({codigoMaterial:String(10000+i),codigoEndereco:i%7===0?"R01-RK01-L01-A":"",semLocalizacao:i%7!==0,nomeMaterial:"Produto "+i,totalDisponivel:i%12,totalFisico:i%12,totalAlocado:0,isSellable:true}));
 const initial=input.map((row,i)=>[row.codigoMaterial,{...row,id:"existing-"+i,active:true,lastSeenBatchId:"previous",totalDisponivel:i<25?row.totalDisponivel+1:row.totalDisponivel}]);
 const h=captureHarness({initialRows:initial,failStampAt:11740});
 const parsed={rows:input,ignored:0,errors:[]};
 await assert.rejects(h.run(parsed),/timeout/);
 assert.equal(h.batch.imported_rows,11765);
 const id=h.batch.id;
 const result=await h.run(parsed);
 assert.equal(h.batch.id,id);
 assert.equal(h.batch.status,"COMPLETED");
 assert.equal(result.importMode,"CARGA_COMPLETA");
 assert.equal(h.rows.size,32941);
 assert.equal([...h.rows.values()].filter(row=>row.lastSeenBatchId===id).length,32941);
 assert.equal(h.events.filter(event=>Object.hasOwn(event,"write")).length,25);
 assert.ok(!h.events.some(event=>event.deactivation));
 assert.equal(h.events.filter(event=>Object.hasOwn(event,"alertInputCount")).at(-1).alertInputCount,32941);
});
test("CAPTAÇÃO compares values rather than trusting stale matching hashes",async()=>{
 const h=captureHarness();
 h.rows.get("1").recordHash="same-hash";
 h.rows.get("1").nomeMaterial="Old name";
 const parsed={...h.parsed,rows:h.parsed.rows.map(r=>({...r,nomeMaterial:"New name",recordHash:"same-hash",totalDisponivel:r.codigoMaterial==="1"?10:8}))};
 await h.run(parsed);
 assert.equal(h.rows.get("1").nomeMaterial,"New name");
 assert.equal(h.rows.get("1").totalDisponivel,10);
});

test("invalid CAPTAÇÃO snapshots fail before creating an import batch", async () => {
  const harness = captureHarness();
  await assert.rejects(harness.run({ ...harness.parsed, ignored: 1 }), /Snapshot CAPTAÇÃO não validado/);
  assert.equal(harness.batch, undefined);
  assert.deepEqual(harness.events, []);
});
