import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createEdgeServer } from "../edge-server/server.mjs";
import { openReplica } from "../edge-server/sync/replica.mjs";
import { pullChanges } from "../edge-server/sync/pull.mjs";

const event = (sequence, warehouse = "VDCG") => ({
  sequence, warehouse, id: "a", operation: "upsert", row: { id: "a", warehouse_code: warehouse, sku: "01314" }
});

test("API local exige token e recusa gravação", async () => {
  const replica = openReplica(":memory:", "VDCG");
  replica.apply([event(1)]);
  const token = "a".repeat(64);
  const server = createEdgeServer({ replica, token, status: () => ({ status: "ok" }) });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const headers = { Authorization: "Bearer " + token };
  try {
    assert.equal((await fetch(base + "/health")).status, 401);
    assert.equal((await fetch(base + "/position?id=a", { method: "POST", headers })).status, 405);
    const response = await fetch(base + "/position?id=a", { headers });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).row.sku, "01314");
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    replica.close();
  }
});

test("pull retoma depois de falha e rejeita origem ou depósito indevido", async () => {
  const replica = openReplica(":memory:", "VDCG");
  const config = { url: "https://example.org/feed", warehouse: "VDCG", token: "token-de-teste" };
  const page = (after, more = false, warehouse = "VDCG") =>
    new globalThis.Response(JSON.stringify({ warehouse, after, more, events: [event(after + 1, warehouse)] }));
  try {
    await assert.rejects(pullChanges(replica, { ...config, url: "http://example.org/feed" }), /origem/i);
    await assert.rejects(pullChanges(replica, config, async (url, options) => {
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Authorization, "Bearer token-de-teste");
      if (url.searchParams.get("after") === "0") return page(0, true);
      throw new Error("rede indisponível");
    }), /rede/);
    assert.equal(replica.cursor(), 1);
    await assert.rejects(pullChanges(replica, config, async () => page(1, false, "VDAR")), /incompatível/);
    assert.equal(await pullChanges(replica, config, async () => page(1)), 2);
  } finally { replica.close(); }
});
