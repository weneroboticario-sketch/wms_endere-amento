import test from "node:test";
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createReplicaGateway } from "../api/wms-vdcg-replica.js";
import { openQuery, sealQuery } from "../edge-server/sealed-query.mjs";

test("VDCG gateway authorizes through official RLS and rejects divergent or stale replicas", async () => {
  const auth = (role) => "Bearer header." +
    Buffer.from(JSON.stringify({ role, sub: "synthetic" })).toString("base64url") + ".signature";
  const user = auth("authenticated");
  const token = "9".repeat(64);
  const calls = [];
  let permitted = [];
  const snapshot = {
    lastSync: new Date().toISOString(), warehouse: "VDCG", source: "CAPTACAO", next: null,
    rows: [{ id: "fake", warehouse_code: "VDCG", source_type: "CAPTACAO", codigo_material: "123", active: true }]
  };
  const handler = createReplicaGateway({
    WMS_VDCG_REPLICA_ENABLED: "true", WMS_VDCG_REPLICA_TOKEN: token,
    WMS_VDCG_REPLICA_ORIGIN: "https://edge.example.test", SUPABASE_ANON_KEY: "public"
  }, async (url, options) => {
    calls.push(url.hostname);
    if (url.hostname.endsWith(".supabase.co")) {
      assert.equal(options.headers.Authorization, user);
      assert.equal(url.searchParams.get("source_type"), "eq.CAPTACAO");
      return Response.json(permitted);
    }
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(url.search, "");
    assert.equal(options.redirect, "error");
    const decoded = openQuery(options.body, token, "request");
    assert.equal(decoded.sku, "123");
    return Response.json({ sealed: sealQuery({ id: decoded.id, snapshot }, token, "response") });
  });
  async function send(authorization = user) {
    const result = {};
    await handler({ method: "GET", headers: { authorization }, query: { sku: "123" } }, {
      setHeader() {},
      status(code) { result.code = code; return this; },
      json(body) { result.body = body; }
    });
    return result;
  }
  assert.equal((await send("invalid")).code, 401);
  assert.equal((await send(auth("anon"))).code, 401);
  assert.equal((await send()).code, 503);
  assert.equal(calls.length, 1);
  permitted = [{ id: "fake" }];
  assert.deepEqual((await send()).body.rows, snapshot.rows);
  permitted.push({ id: "other-visible-position" });
  assert.equal((await send()).code, 503);
  permitted.pop();
  snapshot.lastSync = new Date(Date.now() - 600_000).toISOString();
  assert.equal((await send()).code, 503);
});
