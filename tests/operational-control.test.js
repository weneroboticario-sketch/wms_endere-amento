import assert from "node:assert/strict";
import test from "node:test";
import { operationalControlSignals } from "../src/operational-control.js";

test("operational signals report only actionable evidence in the active warehouse", () => {
  const now = Date.parse("2026-12-17T15:00:00Z");
  const data = {
    warehouse: "VDCG", now,
    replenishments: [
      { warehouseCode: "VDCG", status: "PENDENTE", prioridade: "CLIENTE" },
      { warehouseCode: "VDCG", status: "SEPARADO", cancellationRequestedAt: "pending" },
      { warehouseCode: "VDAR", status: "PENDENTE", prioridade: "CLIENTE" }
    ],
    conferences: [{ warehouseCode: "VDCG" }, { warehouseCode: "VDAR" }],
    batches: [
      { warehouse_code: "VDCG", source_type: "CAPTACAO", status: "COMPLETED", finished_at: "2026-12-17T10:00:00Z" },
      { warehouse_code: "VDCG", source_type: "LOJA", status: "FAILED", finished_at: "2026-12-17T09:00:00Z" }
    ]
  };
  const signals = operationalControlSignals(data);
  assert.deepEqual(signals.map(({ key, count }) => [key, count]), [["cliente", 1], ["conferencia", 1], ["importacao", 1]]);
  assert.match(signals.at(-1).detail, /Captação/);
  assert.doesNotMatch(signals.at(-1).detail, /Loja/);
});

test("empty inputs do not assert an import failure or operational backlog", () => {
  assert.deepEqual(operationalControlSignals({ warehouse: "VDCG", replenishments: [], conferences: [], batches: [] }), []);
});
