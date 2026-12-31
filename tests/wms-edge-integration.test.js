import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createEdgeServer } from "../edge-server/server.mjs";
import { openReplica } from "../edge-server/sync/replica.mjs";
import { pullChanges } from "../edge-server/sync/pull.mjs";
import { openQuery, sealQuery } from "../edge-server/sealed-query.mjs";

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

test("túnel aceita somente leitura autenticada e devolve dados cifrados", async () => {
  const replica = openReplica(":memory:", "VDCG");
  const item = event(1);
  Object.assign(item.row, { codigo_material: "123", source_type: "CAPTACAO", active: true });
  replica.apply([item]);
  const key = "e".repeat(64);
  const server = createEdgeServer({
    replica, token: "a".repeat(64), captureLookup: true, tunnelToken: key,
    status: () => ({ sync: "ok", lastSync: new Date().toISOString() })
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port + "/capture/tunnel";
  const post = (body) => fetch(url, { method: "POST", body });
  const query = { id: "12345678-1234-1234-1234-123456789012", sku: "123", at: Date.now() };
  try {
    assert.equal((await post(sealQuery(query, "f".repeat(64), "request"))).status, 401);
    assert.equal((await post(sealQuery({ ...query, at: query.at - 60_000 }, key, "request"))).status, 400);
    const response = await post(sealQuery(query, key, "request"));
    assert.equal(response.status, 200);
    const { sealed } = await response.json();
    assert.throws(() => openQuery(sealed, key, "request"));
    const decoded = openQuery(sealed, key, "response");
    assert.equal(decoded.id, query.id);
    assert.deepEqual(decoded.snapshot.rows, [item.row]);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    replica.close();
  }
});
