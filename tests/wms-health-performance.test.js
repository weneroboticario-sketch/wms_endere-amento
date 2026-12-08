import test from "node:test";
import assert from "node:assert/strict";
import { checkHealthColumns } from "../src/health-column-probes.js";
import { summarizeRequestHealth } from "../src/request-health.js";

test("schema: verifica em paralelo sem exceder limite e preserva a ordem", async () => {
  let active = 0;
  let peak = 0;
  const columns = Array.from({ length: 15 }, (_, i) => "col_" + i);
  const result = await checkHealthColumns({ wms_stock_positions: columns }, async (_, column) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 2));
    active -= 1;
    return { ok: column !== "col_4" };
  }, { concurrency: 4 });
  assert.ok(peak > 1 && peak <= 4);
  assert.equal(result.checked.length, 15);
  assert.deepEqual(result.checked.map(item => item.column), columns);
  assert.deepEqual(result.missing.map(item => item.column), ["col_4"]);
  assert.equal(result.errors.length, 0);
});

test("schema: isola uma exceção e segue conferindo os demais campos", async () => {
  const result = await checkHealthColumns({ wms_users: ["a", "b", "c"] }, async (_, column) => {
    if (column === "b") throw new Error("Falha de leitura");
    return { ok: true };
  }, { concurrency: 2 });
  assert.equal(result.checked.length, 3);
  assert.deepEqual(result.errors.map(item => item.column), ["b"]);
  assert.equal(result.missing.length, 0);
});

test("latência: calcula percentis sem depender de URLs ou dados do estoque", () => {
  const result = summarizeRequestHealth([
    { endpoint: "base", status: 200, latencyMs: 100 },
    { endpoint: "base", status: 206, latencyMs: 200 },
    { endpoint: "estoque", status: 504, latencyMs: 2500 },
    { endpoint: "estoque", status: 0, latencyMs: 3000 }
  ]);
  assert.equal(result.total, 4);
  assert.equal(result.success, 2);
  assert.equal(result.failed, 2);
  assert.equal(result.partial, 1);
  assert.equal(result.p50Ms, 200);
  assert.equal(result.p95Ms, 3000);
  assert.equal(result.slow, 2);
  assert.equal(result.slowestEndpoint, "estoque");
});

test("latência: amostra vazia não inventa tempo de resposta", () => {
  const result = summarizeRequestHealth([]);
  assert.equal(result.total, 0);
  assert.equal(result.p50Ms, null);
  assert.equal(result.p95Ms, null);
});
