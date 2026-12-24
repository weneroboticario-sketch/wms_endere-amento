import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { reconcileReplenishmentSnapshot } from "../src/replenishment-sync.js";
import { isReplenishmentVisibleInActiveQueue } from "../src/replenishment.js";

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
function extract(name, next, deps) {
  const start = source.indexOf(name), end = source.indexOf(next, start);
  assert.ok(start >= 0 && end > start);
  const functionName = name.match(/function (\w+)/)[1];
  return new Function(...Object.keys(deps), source.slice(start, end) + "\nreturn " + functionName)(...Object.values(deps));
}
const actor = { id: "kaua", role: "OPERADOR" };
test("active queue revalidates even if realtime is marked confirmed", async () => {
  const state = { sync: { actor, warehouse: "VDCG", activeAt: Date.now() - 31000, fullAt: Date.now() - 31000 }, focusRefreshAt: 0 };
  const calls = [];
  const refresh = extract("  function refreshVisibleReplenishmentQueue(", "\n  function updateConnectivityUi", {
    replenishmentState: state, authState: { currentUser: actor }, document: { hidden: false },
    operationalBatch: { busy: false }, transferState: {}, getActiveScreenId: () => "reposicao",
    canAccessScreen: () => true, canUseNetwork: () => true, isSupabaseReady: () => true,
    replenishmentQueueSyncState: () => "confirmed",
    refreshReplenishmentData: async options => { calls.push(options); return true; }, recordPerformanceError: () => {}
  });
  await refresh();
  await refresh();
  assert.deepEqual(calls, [{ activeOnly: true }]);
  state.focusRefreshAt = Date.now() - 6000;
  state.sync.activeAt = Date.now() - 6000;
  await refresh(true);
  assert.equal(calls.length, 2, "returning from background refreshes immediately");
});
test("active snapshot removes unseen pending work, keeps terminal history, and fails honestly on network error", async () => {
  const row = (id,status) => ({ id, status, warehouseCode: "VDCG", updatedAt: "2026-12-24T12:00:00Z" });
  const state = { requests: [row("stale", "PENDENTE"), row("done", "CONCLUIDO")],
    sync: { actor, warehouse: "VDCG", fullAt: Date.now()-40000, cursor: 123 }, syncEpoch: 0 };
  let failed = false;
  const load = extract("  async function performReplenishmentLoad(", "\n  function persistReplenishmentQueueCache", {
    performance: { now: () => 1 }, authState: { currentUser: actor }, replenishmentState: state,
    IS_CP_ALAMO: false, hydrateReplenishmentDataFromCache: async () => false, isSupabaseReady: () => true,
    canUseNetwork: () => true, activeWarehouseCode: () => "VDCG",
    supabaseDb: { from: () => { throw new Error("active-only must not fetch history"); } },
    loadActiveReplenishmentPages: async () => { if (failed) throw new Error("network"); return [row("new","PENDENTE")]; },
    isReplenishmentVisibleInActiveQueue, fromDbReplenishmentRequest: r => r, reconcileReplenishmentSnapshot,
    advanceReplenishmentCursor: () => 123, realtimeState: {}, writeModuleCacheForWarehouse: async () => {},
    recordPerformanceMetric: () => {}, recordPerformanceError: () => {}, isMissingTransferTableError: () => false,
    isMissingColumnError: () => false, formatSupabaseError: e => e.message, getActiveScreenId: () => "reposicao", setStatus: () => {}
  });
  assert.equal(await load("VDCG", { activeOnly: true }), true);
  assert.deepEqual(state.requests.map(r=>r.id).sort(), ["done","new"]);
  assert.equal(state.sync.cursor,123);
  assert.equal(state.syncFailure,false);
  failed = true;
  await load("VDCG", { activeOnly: true });
  assert.equal(state.syncFailure,true);
  assert.deepEqual(state.requests.map(r=>r.id).sort(), ["done","new"]);
});
test("operator sees free and own work, but not other people's collection or other warehouses", () => {
  const visible = extract("  function isReplenishmentInCurrentUserQueue(", "\n  function userCanViewReplenishmentInWarehouse", {
    authState: { currentUser: actor }, normalizeWarehouseCode: x => x, activeWarehouseCode: () => "VDCG",
    IS_CP_ALAMO: false, canClaimReplenishmentRequest: () => false
  });
  assert.equal(visible({ warehouseCode:"VDCG",status:"PENDENTE",responsavelId:"" }), true);
  assert.equal(visible({ warehouseCode:"VDCG",status:"EM_SEPARACAO",responsavelId:"guilherme" }), false);
  assert.equal(visible({ warehouseCode:"VDCG",status:"ATRIBUIDO",responsavelId:"kaua" }), true);
  assert.equal(visible({ warehouseCode:"VDCO",status:"PENDENTE",responsavelId:"" }), false);
});
test("disabled incremental source forces real snapshot rather than confirming an empty delta", async () => {
  let count=0;
  const refresh = extract("  async function refreshReplenishmentFallback(", "\n  var replenishmentExportHistory", {
    IS_CP_ALAMO: false, replenishmentState: {}, isOptionalRealtimeTableDisabled: () => true,
    refreshReplenishmentData: async () => { count++; return true; }
  });
  assert.equal(await refresh(), true);
  assert.equal(count,1);
});
