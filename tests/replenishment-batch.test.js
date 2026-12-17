import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { canCompleteReplenishmentInBatch, completeReplenishmentBatch } from "../src/replenishment-batch.js";

const actor = { id: "operator", role: "OPERADOR" };
const row = { id: "a", updatedAt: "2026-12-17T18:00:00Z", codigoMaterial: "87064", warehouseCode: "VDCG",
  responsavelId: actor.id, status: "SEPARADO", requestedQty: 5, attendedQty: 5, pendingQty: 0 };
const eligible = (item) => canCompleteReplenishmentInBatch(item, actor, "VDCG");

test("only confirmed exact quantities assigned to the current operator can enter a batch", () => {
  assert.equal(eligible(row), true);
  for (const changes of [{ attendedQty: 4 }, { attendedQty: 6 }, { pendingQty: 1 }, { pendingQty: null },
    { status: "ATENDIDO_PARCIAL" }, { status: "EM_SEPARACAO" }, { responsavelId: "other" },
    { warehouseCode: "VDCO" }, { cancellationRequestedAt: "now" }, { updatedAt: "" }, { isDeleted: true }]) {
    assert.equal(eligible({ ...row, ...changes }), false);
  }
  assert.equal(canCompleteReplenishmentInBatch(row, { ...actor, role: "CAIXA" }, "VDCG"), false);
  assert.equal(canCompleteReplenishmentInBatch(row, actor, "VDCG", true), false);
});

test("stale and failed writes leave other eligible rows eligible to finish without duplicate calls", async () => {
  const second = { ...row, id: "b" };
  const stale = { ...row, id: "c" };
  const last = { ...row, id: "d" };
  const current = new Map([["a", row], ["b", second], ["c", { ...stale, updatedAt: "changed" }], ["d", last]]);
  const calls = [];
  const result = await completeReplenishmentBatch([row, second, stale, last, row], {
    current: id => current.get(id), eligible,
    complete: async id => {
      calls.push(id);
      if (id === "b") throw new Error("timeout");
      current.set(id, { ...current.get(id), status: "CONCLUIDO" });
    }
  });
  assert.deepEqual(calls, ["a", "b", "d"]);
  assert.deepEqual(result.completed, ["a", "d"]);
  assert.deepEqual(result.failed.map(entry => entry.id), ["b", "c"]);
  assert.equal(eligible(current.get("a")), false);
});

test("the live queue connects all visible selection controls to the guarded handler", async () => {
  const source = await readFile(new URL("../script.js", import.meta.url), "utf8");
  for (const key of ["all", "select", "clear", "complete", "complete-all", "summary"]) {
    assert.match(source, new RegExp("data-replenishment-batch-" + key));
  }
  assert.match(source, /window\.confirm\("Concluir "/);
  assert.match(source, /return completeReplenishmentRequest\(id, ""\)/);
  assert.match(source, /__expectedUpdatedAt: request\.updatedAt/);
});
