import test from "node:test";
import assert from "node:assert/strict";
import { buildReplenishmentExportRows, fillReplenishmentTemplate, replenishmentCompletionDay, countReplenishmentCompletions, isPersonalReplenishmentExport } from "../src/replenishment-export.js";

const request = (id, overrides = {}) => ({ id, warehouse_code: "VDCG", codigo_material: "00178", quantidade_solicitada: 10, quantidade_atendida: 3, status: "CONCLUIDO", finished_at: "2026-10-09T12:00:00", ...overrides });

test("exports actual quantities, preserves zeros, aggregates codes without repeating requests", () => {
  assert.deepEqual(buildReplenishmentExportRows([
    request("1"), request("1"), request("2", { status: "ENTREGUE_NA_LOJA", quantidade_atendida: 2 }),
    request("3", { quantidade_atendida: 0 }), request("4", { status: "ATENDIDO_PARCIAL" }),
    request("5", { warehouse_code: "VDCO" }), request("6", { is_deleted: true }),
    request("7", { status: "CANCELADO" }), request("8", { status: "SEM_ESTOQUE" }),
    request("9", { export_batch_id: "previous-batch" })
  ], "VDCG"), [["00178", 5]]);
});

test("a new attended request for an exported SKU remains eligible", () => {
  assert.deepEqual(buildReplenishmentExportRows([request("1", { export_batch_id: "old" }), request("2")], "VDCG"), [["00178", 3]]);
  assert.throws(() => buildReplenishmentExportRows([request("1", { quantidade_atendida: "invalid" })], "VDCG"));
});

test("template retains optional headers and legend, material cells are explicit text", () => {
  const workbook = { Sheets: { Materiais: { A1: { v: "Material" }, B1: { v: "Quantidade" }, P1: { v: "TipoMovimentoContabil" } }, Legenda: { A1: { v: "Nome" } } } };
  const original = JSON.parse(JSON.stringify(workbook));
  const XLSX = { utils: { sheet_add_aoa(sheet, rows, options) {
    assert.deepEqual(options, { origin: "A2" });
    rows.forEach((row, i) => { sheet["B" + (i + 2)] = { t: "n", v: row[1] }; });
  } } };
  fillReplenishmentTemplate(XLSX, workbook, [["00178", 3]]);
  assert.deepEqual(workbook.Sheets.Materiais.A2, { t: "s", v: "00178", z: "@" });
  assert.deepEqual(workbook.Sheets.Materiais.B2, { t: "n", v: 3 });
  assert.deepEqual(workbook.Sheets.Materiais.P1, original.Sheets.Materiais.P1);
  assert.deepEqual(workbook.Sheets.Legenda, original.Sheets.Legenda);
});

test("operator completion is attributed only to the actual completer on the local day, not assigned or requested", () => {
 const row={id:"own",status:"CONCLUIDO",completedById:"op-a",responsavelId:"op-b",finishedAt:"2026-12-12T02:00:00Z",attendedQty:3};
 const items=[row,row,{...row,id:"other",completedById:"op-b",responsavelId:"op-a"},
 {...row,id:"test",isTest:true},{...row,id:"pending",status:"SEPARADO"},{...row,id:"zero",attendedQty:0},{...row,id:"tomorrow",finishedAt:"2026-12-12T04:00:00Z"}];
 assert.equal(replenishmentCompletionDay(row.finishedAt),"2026-12-11");
 assert.equal(countReplenishmentCompletions(items,"op-a","2026-12-11"),1);
 assert.equal(countReplenishmentCompletions(items,"op-b","2026-12-11"),1);
 assert.equal(countReplenishmentCompletions(items,null,"2026-12-11"),2);
 assert.equal(isPersonalReplenishmentExport({requests:[{completed_by_id:"op-a"}]},"op-a"),true);
 assert.equal(isPersonalReplenishmentExport({requests:[{completed_by_id:"op-a"},{completed_by_id:"op-b"}]},"op-a"),false);
 assert.equal(isPersonalReplenishmentExport({requests:[{codigo_material:"12345"}]},"op-a"),false);
});
