import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCaptureHandler } from "../supabase/functions/wms-edge-captacao-vdcg/handler.mjs";
import { refreshCaptureInternet } from "../edge-server/sync/capture-internet.mjs";
import { openReplica } from "../edge-server/sync/replica.mjs";

const token = "a".repeat(64);
const scope = "https://bzqulgdtfpcmkyaldssy.supabase.co";
const row = { id: "id-1", warehouse_code: "VDCG", source_type: "CAPTACAO", codigo_material: "01314",
  codigo_endereco: "R01-RK01-L01-A", total_fisico: 2, total_alocado: 0, total_disponivel: 2, updated_at: "2026-12-30" };

test("endpoint só lê IDs autorizados, ignora filtros externos e rejeita token errado", async () => {
  let calls = 0;
  const handler = createCaptureHandler({
    url: scope, key: "credencial-ficticia", tokenHash: createHash("sha256").update(token).digest("hex"),
    ids: ["id-1"], request: async (url, options) => {
      calls++;
      assert.equal(options.method, "GET");
      assert.equal(url.searchParams.get("warehouse_code"), "eq.VDCG");
      assert.equal(url.searchParams.get("source_type"), "eq.CAPTACAO");
      assert.equal(url.searchParams.get("active"), "eq.true");
      assert.equal(url.searchParams.get("id"), "in.(id-1)");
      return globalThis.Response.json([row]);
    }
  });
  const address = scope + "/functions/v1/wms-edge-captacao-vdcg?warehouse=VDAR&source=LOJA";
  assert.equal((await handler(new globalThis.Request(address))).status, 401);
  assert.equal((await handler(new globalThis.Request(address, { method: "DELETE" }))).status, 405);
  assert.equal(calls, 0);
  const response = await handler(new globalThis.Request(address, { headers: { Authorization: "Bearer " + token } }));
  assert.equal(response.status, 200);
  assert.equal(calls, 1);
  assert.deepEqual((await response.json()).rows, [row]);
});

test("réplica HTTPS mantém checkpoint offline, rejeita escopo estranho e retoma sem regravar", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wms-edge-https-"));
  const database = join(folder, "pilot.sqlite");
  const refresh = (rows) => refreshCaptureInternet(database, token, async () =>
    globalThis.Response.json({ project: "bzqulgdtfpcmkyaldssy", warehouse: "VDCG",
      source: "CAPTACAO", ids: ["id-1"], rows }));
  try {
    assert.deepEqual(await refresh([row]), { checkpoint: 1, changed: 1 });
    await assert.rejects(refreshCaptureInternet(database, token, async () => { throw new Error("Sem rede"); }), /Sem rede/);
    await assert.rejects(refresh([{ ...row, source_type: "LOJA" }]), /Captação VDCG/);
    const replica = openReplica(database, "VDCG");
    try { assert.equal(replica.cursor(), 1); assert.equal(replica.get("id-1").total_disponivel, 2); } finally { replica.close(); }
    assert.deepEqual(await refresh([row]), { checkpoint: 1, changed: 0 });
    assert.deepEqual(await refresh([{ ...row, total_disponivel: 1 }]), { checkpoint: 2, changed: 1 });
  } finally { await rm(folder, { recursive: true, force: true }); }
});
