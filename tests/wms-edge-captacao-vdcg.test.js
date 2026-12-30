import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyCaptureDelta, reconcileCapture } from "../edge-server/sync/captacao-vdcg.mjs";

const row = (id, total_disponivel = "1") => ({
  id, warehouse_code: "VDCG", source_type: "CAPTACAO", codigo_material: "01314",
  codigo_endereco: "R01-RK01-L01-A", total_fisico: "1", total_alocado: "0",
  total_disponivel, updated_at: "2026-12-30T00:00:00Z"
});

test("conciliação preserva o escopo, identifica mudanças e reaplica lotes locais", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wms-capture-pilot-"));
  try {
    const file = join(folder, "replica.sqlite");
    const first = reconcileCapture([], [row("a"), row("b")], 0);
    assert.equal(applyCaptureDelta(file, { from: 0, events: first }), 2);
    const next = reconcileCapture([row("b"), row("a")], [row("a", "0"), row("c")], 2);
    assert.deepEqual(next.map((event) => [event.id, event.operation]), [["a", "upsert"], ["b", "delete"], ["c", "upsert"]]);
    assert.equal(applyCaptureDelta(file, { from: 2, events: next }), 5);
    assert.equal(applyCaptureDelta(file, { from: 2, events: next }), 5);
    assert.throws(() => reconcileCapture([], [{ ...row("x"), source_type: "LOJA" }], 0), /escopo|Captação/);
    assert.throws(() => applyCaptureDelta(file, { from: 5, events: [
      { ...next[0], sequence: 6, row: { ...row("a"), warehouse_code: "VDAR" } }
    ] }), /escopo/);
  } finally { await rm(folder, { recursive: true, force: true }); }
});
