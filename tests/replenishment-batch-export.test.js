import test from "node:test";
import assert from "node:assert/strict";
import { completeReplenishmentBatch, canCompleteReplenishmentInBatch } from "../src/replenishment-batch.js";
import { buildReplenishmentExportRows } from "../src/replenishment-export.js";

test("only successful selected conclusions enter export, never unselected active or failed rows", async () => {
  const actor = {id:"op", role:"OPERADOR"};
  const make = (id, sku, quantity=2) => ({id, codigoMaterial:sku, warehouseCode:"VDCG", responsavelId:actor.id,
    status:"SEPARADO", updatedAt:"2026-12-21T12:00:00Z", requestedQty:quantity, attendedQty:quantity, pendingQty:0});
  const a=make("a","01314",2), b=make("b","01314",3), failed=make("failed","87064"), unselected=make("unselected","50677");
  const stale=make("stale","90513"), pending={...make("pending","58506"),status:"PENDENTE",attendedQty:0,pendingQty:2},
    partial={...make("partial","90310"),status:"ATENDIDO_PARCIAL",attendedQty:1,pendingQty:1};
  const map=new Map([a,b,failed,unselected,stale,pending,partial].map(row=>[row.id,row]));
  map.set(stale.id,{...stale,updatedAt:"2026-12-21T12:01:00Z"});
  const result=await completeReplenishmentBatch([a,b,failed,stale,pending,partial,a],{
    current:id=>map.get(id),eligible:row=>canCompleteReplenishmentInBatch(row,actor,"VDCG"),
    complete:async id=>{if(id==="failed")throw Error("network"); map.set(id,{...map.get(id),status:"CONCLUIDO"});}
  });
  assert.deepEqual(result.completed,["a","b"]);
  assert.deepEqual(result.failed.map(row=>row.id),["failed","stale","pending","partial"]);
  const db=[...map.values()].map(row=>({id:row.id,codigo_material:row.codigoMaterial,warehouse_code:row.warehouseCode,status:row.status,quantidade_atendida:row.attendedQty}));
  const terminal={...db[0],codigo_material:"99999",quantidade_atendida:99};
  db.push({...terminal,id:"cancel",status:"CANCELADO"},{...terminal,id:"no-stock",status:"SEM_ESTOQUE"},
    {...terminal,id:"exported",export_batch_id:"lot"},{...terminal,id:"exported-time",exported_at:"2026-12-21"},
    {...terminal,id:"another",warehouse_code:"VDAR"},{...terminal,id:"test",is_test:true},
    {...terminal,id:"deleted",is_deleted:true},{...terminal,id:"zero",quantidade_atendida:0},db[0]);
  assert.deepEqual(buildReplenishmentExportRows(db,"VDCG"),[["01314",5]]);
  assert.equal(map.get("unselected").status,"SEPARADO");
});
