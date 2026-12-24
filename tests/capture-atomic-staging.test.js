import test from "node:test";
import assert from "node:assert/strict";
import {stageCaptureSnapshot} from "../src/capture-atomic-staging.js";
const digest="a".repeat(64);
const rows=n=>Array.from({length:n},(_,i)=>({codigo_material:String(i+10000),codigo_endereco:"",total_fisico:i,total_alocado:0,total_disponivel:i}));
test("32.981 posições enviadas ao staging, sem anunciar saldo gravado",async()=>{
 const stage=new Map(); let progress;
 const result=await stageCaptureSnapshot({batchId:"b",digest,rows:rows(32981),rpc:async(name,args)=>{assert.equal(name,"wms_capture_stage_chunk");args.p_rows.forEach((r,i)=>stage.set(args.p_start+i,r));return {data:args.p_rows.length}},onProgress:p=>progress=p});
 assert.equal(stage.size,32981);assert.equal(result.committed,0);assert.equal(progress.staged,32981);
});
test("timeout depois de receber um chunk repete a mesma identidade sem duplicar",async()=>{
 const stage=new Map();let timeout=true;
 const result=await stageCaptureSnapshot({batchId:"b",digest,rows:rows(601),rpc:async(_name,args)=>{args.p_rows.forEach((r,i)=>stage.set(args.p_start+i,r));if(timeout){timeout=false;throw Error("network timeout")}return {data:args.p_rows.length}}});
 assert.equal(stage.size,601);assert.equal(result.staged,601);
});
test("falha permanente não anuncia commit",async()=>{
 const progress=[];
 await assert.rejects(stageCaptureSnapshot({batchId:"b",digest,rows:rows(401),rpc:async(_name,args)=>args.p_start===0?{data:200}:{error:{code:"42501",message:"Estoque não autorizado"}},onProgress:p=>progress.push(p)}),/Estoque não autorizado/);
 assert.deepEqual(progress,[{staged:200,total:401,committed:0}]);
});
test("duplicatas e valores inválidos bloqueiam antes de enviar",async()=>{
 let calls=0;const rpc=async()=>{calls++;return {data:2}};
 const row=rows(1)[0];
 await assert.rejects(stageCaptureSnapshot({batchId:"b",digest,rows:[row,row],rpc}),/duplicada/);
 await assert.rejects(stageCaptureSnapshot({batchId:"b",digest,rows:[{...row,total_fisico:NaN}],rpc}),/inválida/);
 assert.equal(calls,0);
});
