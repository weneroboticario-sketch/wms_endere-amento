import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const preflightStart = script.indexOf("    var safeDuplicates = captureSafety");
const preflight = script.slice(preflightStart, script.indexOf("    var requestId =", preflightStart));
const guard = preflight + script.slice(script.indexOf("      function obsoleteCaptureAddress"), script.indexOf("      var upsertRows ="));
const zeroStart = script.indexOf("      var snapshotZeroPositions =");
const zeroEnd = script.indexOf("      // Inativação fica restrita",zeroStart);
const zeroBody = script.slice(zeroStart,zeroEnd);
const fixture = (mode="CARGA_COMPLETA",confirm=true,ignored=0) => {
  const currentRows = Array.from({length:32942},(_,i)=>({
    id:String(i),codigoMaterial:String(i),codigoEndereco:"R01-RK07-L02-C",
    totalFisico:i===1107?3:0,totalAlocado:0,totalDisponivel:i===1107?3:0,
    active:true,lastSeenBatchId:"historical",sourceType:"CAPTACAO"
  }));
  const incomingSkuKeys=new Set(currentRows.slice(0,1107).map(x=>x.codigoMaterial));
  const incomingKeys=Object.fromEntries([...incomingSkuKeys].map(x=>[x,true]));
  return { sourceType:"CAPTACAO",importMode:mode,parsed:{rows:currentRows.slice(0,1107),errors:[],ignored},captureSafety:true,currentRows,incomingSkuKeys,incomingKeys,duplicateActiveIds:{},warehouseCode:"VDCG",stockPositionOperationalKey:(_s,p)=>p.codigoMaterial,normalizeSkuKey:String,window:{confirm:()=>confirm},unlocatedSkuKeySet:{},stockPositionLocation:p=>p.codigoEndereco,metrics:{changedSkus:[]},normalizeSku:String,batchId:"today",IS_CP_ALAMO:false,now:"now",calculateStockRecordHash:()=>"hash",toDbStockPosition:r=>r,setStatus:()=>{},upsertStockImportPositions:async rows=>{return rows;} };
};
test("1107 SKUs com saldo são snapshot integral perante catálogo histórico de 32942",()=>{
 const context=fixture();vm.runInNewContext(guard,context);
 assert.equal(context.importMode,"CARGA_COMPLETA");
});
test("rejeita snapshot com linha ignorada ou confirmação cancelada",()=>{
 assert.throws(()=>vm.runInNewContext(guard,fixture("CARGA_COMPLETA",true,1)),/não validado/);
 assert.throws(()=>vm.runInNewContext(guard,fixture("CARGA_COMPLETA",false)),/cancelada/);
});
test("ausente perde os três saldos mas continua ativo com endereço e presença histórica",async()=>{
 const context=fixture();vm.runInNewContext(guard,context);
 let rows=[];context.upsertStockImportPositions=async values=>{rows=values;};
 await vm.runInNewContext("(async()=>{"+zeroBody+"})()",context);
 assert.equal(rows.length,1);
 assert.equal(rows[0].totalFisico,0);assert.equal(rows[0].totalAlocado,0);assert.equal(rows[0].totalDisponivel,0);
 assert.equal(rows[0].codigoEndereco,"R01-RK07-L02-C");assert.equal(rows[0].active,true);
 assert.equal(rows[0].lastSeenBatchId,"historical");
});
test("carga parcial CAPTAÇÃO também zera ausentes e preserva localização",async()=>{
 const context=fixture("CARGA_PARCIAL");vm.runInNewContext(guard,context);
 let rows=[];context.upsertStockImportPositions=async values=>{rows=values;};
 await vm.runInNewContext("(async()=>{"+zeroBody+"})()",context);
 assert.equal(context.importMode,"CARGA_PARCIAL");
 assert.equal(rows.length,1); assert.equal(rows[0].totalFisico,0);
 assert.equal(rows[0].totalAlocado,0); assert.equal(rows[0].totalDisponivel,0);
 assert.equal(rows[0].codigoEndereco,"R01-RK07-L02-C");
 assert.equal(rows[0].lastSeenBatchId,"historical");
});
test("carga parcial CAPTAÇÃO também protege contra arquivo inválido ou não confirmado",()=>{
 assert.throws(()=>vm.runInNewContext(guard,fixture("CARGA_PARCIAL",true,1)),/não validado/);
 assert.throws(()=>vm.runInNewContext(guard,fixture("CARGA_PARCIAL",false)),/cancelada/);
});
test("carga parcial fora da CAPTAÇÃO WMS mantém a regra original",async()=>{
 const context=fixture("CARGA_PARCIAL");context.captureSafety=false;context.sourceType="LOJA";
 vm.runInNewContext(guard,context);
 context.upsertStockImportPositions=async()=>assert.fail("Não deve zerar");
 await vm.runInNewContext("(async()=>{"+zeroBody+"})()",context);
 assert.equal(context.metrics.zeroed,0);
});

test("snapshot com duplicata idêntica comprovada mantém a regra de zerar ausentes",async()=>{
 const context=fixture("CARGA_COMPLETA",true,1);context.parsed.safeDuplicateCount=1;
 vm.runInNewContext(guard,context);let rows=[];context.upsertStockImportPositions=async values=>{rows=values;};
 await vm.runInNewContext("(async()=>{"+zeroBody+"})()",context);
 assert.equal(rows.length,1);assert.equal(rows[0].totalDisponivel,0);assert.equal(rows[0].codigoEndereco,"R01-RK07-L02-C");
});
