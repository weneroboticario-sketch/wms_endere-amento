import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
function extract(name) {
  const start = source.indexOf("function " + name + "(");
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n  }", start) + 4);
}
const actor = { id: "a" };
const row = { id: "r", updatedAt: "v1", warehouseCode: "VDCG", pendingQty: 4, requestedQty: 4, attendedQty: 0, status: "PENDENTE" };
test("lote: primeiro reserva, só depois permite confirmar coleta própria", () => {
  const context = { authState: { currentUser: actor }, activeWarehouseCode: () => "VDCG",
    usesReplenishmentRoute: () => true, replenishmentIsScheduledForFuture: () => false,
    canClaimReplenishmentRequest: r => r.status === "PENDENTE" && !r.responsavelId };
  const f = runInNewContext(["operationalPendingQuantityEligible", "operationalClaimEligible", "operationalAttendEligible"].map(extract).join("\n") + "\n({claim: operationalClaimEligible, attend: operationalAttendEligible})", context);
  assert.equal(f.claim(row), true);
  assert.equal(f.attend(row), false);
  assert.equal(f.attend({ ...row, status: "EM_SEPARACAO", responsavelId: "b" }), false);
  assert.equal(f.claim({ ...row, status: "EM_SEPARACAO", responsavelId: "a" }), false);
  assert.equal(f.attend({ ...row, status: "EM_SEPARACAO", responsavelId: "a" }), true);
  for (const patch of [{ archived: true }, { cancellationRequestedAt: "now" }, { isDeleted: true }, { warehouseCode: "OTHER" }, { updatedAt: "" }, { pendingQty: 0 }]) {
    assert.equal(f.claim({ ...row, ...patch }), false);
    assert.equal(f.attend({ ...row, status: "EM_SEPARACAO", responsavelId: "a", ...patch }), false);
  }
});
test("fila bloqueia alterações offline, sem confirmação, com confirmação antiga ou de outro escopo", () => {
  let online = true, warehouse = "VDCG", clock = 100000;
  const state = { sync: { actor, warehouse: "VDCG", confirmedAt: 99999, activeAt: 99999 }, syncFailure: false };
  const context = { IS_CP_ALAMO: false, replenishmentState: state, authState: { currentUser: actor }, canUseNetwork: () => online, activeWarehouseCode: () => warehouse, getActiveScreenId: () => "reposicao", Date: { now: () => clock } };
  const check = runInNewContext(extract("replenishmentQueueSyncState") + "\nreplenishmentQueueSyncState", context);
  assert.equal(check(), "confirmed");
  online = false; assert.equal(check(), "offline");
  online = true; state.syncFailure = true; assert.equal(check(), "reconnecting");
  state.syncFailure = false; clock += 90000; assert.equal(check(), "reconnecting");
  clock = 100000; warehouse = "OTHER"; assert.equal(check(), "reconnecting");
  warehouse = "VDCG"; context.authState.currentUser = { id: "b" }; assert.equal(check(), "reconnecting");
  context.authState.currentUser = actor; assert.equal(check(), "confirmed");
  state.sync.activeAt = 1; assert.equal(check(), "reconnecting", "fresh incremental cursor cannot certify old active snapshot");
});
test("lote não assume automaticamente durante atendimento e reserva mantém versão confirmada", () => {
  const body = extract("handleOperationalBatchClick");
  assert.match(body, /if \(action === "claim"\) \{\s*var claimed = await claimReplenishmentRequest\(id\)/);
  assert.doesNotMatch(body, /if \(canClaimReplenishmentRequest\(row\)\) row = await claimReplenishmentRequest/);
  assert.match(body, /attended\.set\(id,replenishmentBatchVersion\(claimed\)\)/);
  assert.match(body, /replenishmentQueueSyncState\(\)==="confirmed"/);
});
test("reserva usa comparação atômica do status e da versão; resultado atrasado não substitui revisão nova", () => {
  const body = extract("claimReplenishmentRequest");
  assert.match(body, /\.eq\("status", "PENDENTE"\)/);
  assert.match(body, /\.eq\("updated_at", request\.updatedAt\)/);
  assert.match(body, /chooseReplenishmentRevision\(getReplenishmentById\(id\), saved\) !== saved/);
});
