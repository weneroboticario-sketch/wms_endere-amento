import assert from "node:assert/strict";
import test from "node:test";
import { canAssignReplenishmentInBatch, groupReplenishmentRoute, replenishmentOperationalTable } from "../src/replenishment-operational-table.js";
import { replenishmentOutboxScope, sendPendingReplenishment } from "../src/replenishment-outbox.js";

const entry = (id, sku, code, priority = 1) => ({ item: { id, codigoMaterial: sku }, address: { code, rua: "1" }, priority });

test("groups matching SKU and address without merging request identity or breaking urgent priority", () => {
  const route = [
    entry("urgent", "87064", "A", 0), entry("one", "87064", "A"),
    entry("other", "12345", "A"), entry("two", "087064", "A"), entry("other-address", "87064", "B")
  ];
  const key = sku => sku.replace(/^0+/, "");
  const groups = groupReplenishmentRoute(route, key);
  assert.deepEqual(groups.map(section => section.groups.map(group => group.entries.map(row => row.item.id))),
    [[["urgent"]], [["one", "two"], ["other"], ["other-address"]]]);
  const html = replenishmentOperationalTable(route, { skuKey: key, rowHtml: row => `<tr><td>${row.item.id}</td></tr>`, streetAction: () => "" });
  assert.match(html, /SKU 87064 · 2 pedidos/);
  assert.equal((html.match(/<td>one<\/td>|<td>two<\/td>/g) || []).length, 2);
});

test("bulk assignment allows only leaders and unclaimed requests in the current warehouse", () => {
  const actor = { id: "leader", role: "SUPERVISOR" };
  const row = { id: "r", updatedAt: "now", status: "PENDENTE", attendedQty: 0, warehouseCode: "VDCG" };
  assert.equal(canAssignReplenishmentInBatch(row, actor, "VDCG"), true);
  for (const patch of [{ status: "SEPARADO" }, { responsavelId: "other" }, { warehouseCode: "VDAR" }, { cancellationRequestedAt: "now" }, { attendedQty: 1 }]) {
    assert.equal(canAssignReplenishmentInBatch({ ...row, ...patch }, actor, "VDCG"), false);
  }
  assert.equal(canAssignReplenishmentInBatch(row, { ...actor, role: "OPERADOR" }, "VDCG"), false);
});

test("lost acknowledgement keeps the pending item and retry uses the original key", async () => {
  const scope = replenishmentOutboxScope("operator", "VDCG");
  assert.notEqual(scope, replenishmentOutboxScope("other", "VDCG"));
  assert.notEqual(scope, replenishmentOutboxScope("operator", "VDAR"));
  const row = { id: "action-87064", data: { codigoMaterial: "87064", requestedQty: 4 } };
  const removals = [], committed = new Map();
  const outbox = { remove: async (...args) => removals.push(args) };
  await assert.rejects(sendPendingReplenishment(outbox, scope, row, async data => {
    committed.set(data.idempotencyKey, { id: "saved" });
    throw Error("connection lost");
  }), /connection lost/);
  assert.equal(removals.length, 0);
  const result = await sendPendingReplenishment(outbox, scope, row, async data => {
    assert.equal(data.requireIdempotency, true);
    return committed.get(data.idempotencyKey);
  });
  assert.equal(result.id, "saved");
  assert.deepEqual(removals, [[scope, "action-87064"]]);
  assert.equal(committed.size, 1);
});
