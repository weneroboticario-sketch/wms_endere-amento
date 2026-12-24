import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const start = source.indexOf("  function stockPositionComparable(");
const end = source.indexOf("\n  function stockPositionChanged", start);
assert.ok(start >= 0 && end > start);
const comparable = new Function("normalizeText","normalizeSku","normalizeHeader",source.slice(start,end)+"\nreturn stockPositionComparable;")(
  value=>String(value??"").trim(),value=>String(value??"").trim(),
  value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"")
);
const row = {codigoMaterial:"46891",nomeMaterial:"O.U.I KIT CAIXA G 2021",totalDisponivel:185,totalFisico:185,totalAlocado:0,codigoEndereco:"R01-RK01-L01-A",isSellable:true};
test("VDCG CAPTAÇÃO validates server-classified Antilhas without requiring sellable=true",()=>{
  const server={...row,isSellable:false};
  assert.equal(comparable(row,"CAPTACAO",true),comparable(server,"CAPTACAO",true));
  assert.notEqual(comparable(row,"CAPTACAO"),comparable(server,"CAPTACAO"));
});
test("VDCG classification exception does not hide physical, allocated, available or address divergence",()=>{
  for(const patch of [{totalFisico:184},{totalAlocado:1},{totalDisponivel:184},{codigoEndereco:"R01-RK01-L01-B"},{nomeMaterial:"other"},{codigoMaterial:"46892"}]){
    assert.notEqual(comparable(row,"CAPTACAO",true),comparable({...row,isSellable:false,...patch},"CAPTACAO",true));
  }
});
test("1,137 rows with 65 classifications different validate completely without relaxing batch membership",()=>{
  const parsed=Array.from({length:1137},(_,i)=>({...row,codigoMaterial:String(10000+i)}));
  const persisted=parsed.map((r,i)=>({...r,isSellable:i>=65,lastSeenBatchId:"batch"}));
  const matches=(skip)=>parsed.filter((r,i)=>persisted[i].lastSeenBatchId==="batch" && comparable(r,"CAPTACAO",skip)===comparable(persisted[i],"CAPTACAO",skip)).length;
  assert.equal(matches(false),1072);
  assert.equal(matches(true),1137);
  persisted[0].lastSeenBatchId="previous";
  assert.equal(matches(true),1136);
  assert.match(source,/position\.lastSeenBatchId === batchId && stockPositionComparable\(position, sourceType, warehouseCode === "VDCG"\)/);
  assert.match(source,/if \(validated !== parsed\.rows\.length\) throw new Error/);
});
