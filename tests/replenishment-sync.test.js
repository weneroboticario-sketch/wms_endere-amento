import test from "node:test";
import assert from "node:assert/strict";
import { chooseReplenishmentRevision, reconcileReplenishmentSnapshot, advanceReplenishmentCursor } from "../src/replenishment-sync.js";
import { isReplenishmentVisibleInActiveQueue } from "../src/replenishment.js";

const pending = { id: "request-87064", status: "PENDENTE", updatedAt: "2026-12-17T18:00:00Z" };
const assigned = { ...pending, status: "EM_SEPARACAO", updatedAt: "2026-12-17T18:01:00Z" };
const partial = { ...pending, status: "ATENDIDO_PARCIAL", updatedAt: "2026-12-17T18:02:00Z" };
const completed = { ...pending, status: "CONCLUIDO", updatedAt: "2026-12-17T18:03:00Z" };

test("two devices converge after a completion, late event and reconnection", () => {
  let first = [assigned];
  let second = [pending];
  first = reconcileReplenishmentSnapshot(first, [[partial]], new Map());
  assert.equal(first[0].status, "ATENDIDO_PARCIAL");
  first = reconcileReplenishmentSnapshot(first, [[partial]], new Map([[completed.id, completed]]));
  second = reconcileReplenishmentSnapshot(second, [[completed], [pending]], new Map([[assigned.id, assigned]]));
  for (const device of [first, second]) {
    assert.deepEqual(device, [completed]);
    assert.deepEqual(device.filter(isReplenishmentVisibleInActiveQueue), []);
  }
  assert.equal(chooseReplenishmentRevision(completed, { ...pending, updatedAt: "2026-12-17T23:00:00Z" }), completed);
});

test("late updates cannot replace newer partial service, and explicit deletion removes the record", () => {
  assert.equal(chooseReplenishmentRevision(partial, assigned), partial);
  assert.deepEqual(reconcileReplenishmentSnapshot([partial], [[pending]], new Map([[pending.id, null]])), []);
});

test("closed records stay in history and a distinct request for the same SKU stays active", () => {
  const distinct = { ...pending, id: "separate-request-87064" };
  const canceled = { ...pending, status: "CANCELADO" };
  const result = reconcileReplenishmentSnapshot([], [[canceled, distinct], [pending]], new Map());
  assert.deepEqual(result.filter(isReplenishmentVisibleInActiveQueue), [distinct]);
  assert.ok(result.includes(canceled));
});

test("polling cursor uses returned timestamps, ignores future clocks and never regresses", () => {
  const now = Date.parse("2026-12-17T18:05:00Z");
  const cursor = advanceReplenishmentCursor(0, [
    { updated_at: "2026-12-17T18:00:00Z" }, { updated_at: "2026-12-17T18:02:00Z" },
    { updated_at: "2026-12-18T18:02:00Z" }, { updated_at: "invalid" }
  ], now);
  assert.equal(cursor, Date.parse("2026-12-17T18:02:00Z"));
  assert.equal(advanceReplenishmentCursor(cursor, [{ updated_at: "2026-12-17T18:01:00Z" }], now), cursor);
});

// A mobile cache with a fast clock must never resurrect a server-reserved request.
test("server snapshot replaces future-clock pending cache with actual reservation", () => {
  const cached = { id: "85054", status: "PENDENTE", responsavelId: "", updatedAt: "2026-12-24T13:02:47.141Z" };
  const server = { ...cached, status: "EM_SEPARACAO", responsavelId: "operator", updatedAt: "2026-12-24T12:27:50.847Z" };
  assert.deepEqual(reconcileReplenishmentSnapshot([cached], [[server]], new Map()), [server]);
  // A server-confirmed return can likewise replace a stale terminal cache.
  assert.deepEqual(reconcileReplenishmentSnapshot([{ ...cached, status: "CONCLUIDO" }], [[server]], new Map()), [server]);
  assert.deepEqual(reconcileReplenishmentSnapshot([cached], [[]], new Map()), []);
});
