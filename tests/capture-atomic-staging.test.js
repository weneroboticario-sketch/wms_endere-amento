import test from "node:test";
import assert from "node:assert/strict";
import {captureDigest,stageCaptureSnapshot,finalizeCaptureSnapshot} from "../src/capture-atomic-staging.js";
const rows=n=>Array.from({length:n},(_,i)=>({codigo_material:String(i+10000),codigo_endereco:"",sem_localizacao:true,total_fisico:i,total_alocado:0,total_disponivel:i}));
test("32.981 posições, digest exato dos chunks e progresso sem commit",async()=>{
 const data=rows(32981),digest=await captureDigest(data),stage=new Map();let progress;
 const result=await stageCaptureSnapshot({batchId:"b",digest,rows:data,rpc:async(name,args)=>{assert.equal(name,"wms_capture_stage_chunk_v4");stage.set(args.p_start,JSON.parse(args.p_rows_text));return {data:JSON.parse(args.p_rows_text).length}},onProgress:p=>progress=p});
 assert.equal(await captureDigest([...stage.values()].flat()),digest);
 assert.equal(result.committed,0);assert.equal(progress.staged,32981);
});
test("timeout depois do recebimento repete o mesmo chunk sem duplicar",async()=>{
 const data=rows(601),stage=new Map();let timeout=true;
 const result=await stageCaptureSnapshot({batchId:"b",digest:await captureDigest(data),rows:data,wait:async()=>{},rpc:async(_name,args)=>{stage.set(args.p_start,args.p_rows_text);if(timeout){timeout=false;throw Error("network timeout")}return {data:JSON.parse(args.p_rows_text).length}}});
 assert.equal([...stage.values()].flatMap(JSON.parse).length,601);assert.equal(result.staged,601);
});
test("permissão negada nunca avança para commit",async()=>{
 const data=rows(401),progress=[];
 await assert.rejects(stageCaptureSnapshot({batchId:"b",digest:await captureDigest(data),rows:data,rpc:async(_name,args)=>args.p_start===0?{data:200}:{error:{code:"42501",message:"Estoque não autorizado"}},onProgress:p=>progress.push(p)}),/Estoque não autorizado/);
 assert.deepEqual(progress,[{staged:200,total:401,committed:0}]);
});
test("duplicata, quantidade inválida e localização desconhecida bloqueiam antes da rede",async()=>{
 let calls=0;const rpc=async()=>{calls++;return {data:2}},row=rows(1)[0],digest="a".repeat(64);
 for(const bad of [[row,row],[{...row,total_fisico:NaN}],[{...row,sem_localizacao:false}]]) await assert.rejects(stageCaptureSnapshot({batchId:"b",digest,rows:bad,rpc}));
 assert.equal(calls,0);
});
test("resposta perdida após commit é recuperada só por status correspondente ao digest",async()=>{
 const digest="a".repeat(64),args={p_batch_id:"b",p_digest:digest};
 const rpc=async()=>{throw Error("timeout")};
 assert.equal((await finalizeCaptureSnapshot({rpc,args,readStatus:async()=>({id:"b",status:"COMPLETED",request_id:"capture-v4:"+digest})})).recovered,true);
 await assert.rejects(finalizeCaptureSnapshot({rpc,args,readStatus:async()=>({id:"b",status:"PROCESSING",request_id:"capture-v4:"+digest})}),/timeout/);
 await assert.rejects(finalizeCaptureSnapshot({rpc,args,readStatus:async()=>({id:"b",status:"COMPLETED",request_id:"other"})}),/timeout/);
});

test("WMS VDCG routes to atomic import, CP and LOJA remain legacy, binding preview cannot write",async()=>{
 const {readFile}=await import("node:fs/promises");
 const source=await readFile(new URL("../script.js",import.meta.url),"utf8");
 assert.match(source,/atomicCapture = !IS_CP_ALAMO && sourceType === "CAPTACAO" && activeWarehouseCode\(\) === "VDCG"/);
 const route=source.slice(source.indexOf("  async function importStockFromInput("),source.indexOf("  function validateStockWorkbookSignature("));
 assert.match(route,/atomicCapture\s*\? await saveAtomicVdcgCapture/);
 assert.match(route,/: await saveStockImportBatch/);
 const atomic=source.slice(source.indexOf("  async function saveAtomicVdcgCapture("),source.indexOf("  async function saveStockImportBatch("));
 assert.match(atomic,/stageCaptureSnapshot/);
 assert.match(atomic,/window.confirm/);
 assert.match(atomic,/syncBindingsFromLocatedStockImport\("CAPTACAO",parsed.rows,"VDCG",nowIso\(\),true\)/);
 assert.match(atomic,/finalizeCaptureSnapshot/);
 assert.doesNotMatch(atomic,/upsertStockImportPositions|stampStockImportPresence|updateStockRowsByIds|generateNegativeStockAlerts/);
});
