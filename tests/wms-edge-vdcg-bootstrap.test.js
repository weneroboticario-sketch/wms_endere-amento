import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootstrapCaptureVdcg } from "../edge-server/sync/bootstrap-capture-vdcg.mjs";
import { createSnapshotHandler } from "../supabase/functions/wms-edge-vdcg-snapshot/handler.mjs";

test("carga real usa GET paginado e retoma sem duplicar o SQLite", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wms-vdcg-bootstrap-"));
  const token = "a".repeat(64);
  const row = (id) => ({ id, warehouse_code: "VDCG", source_type: "CAPTACAO", active: true, codigo_material: id });
  const source = createSnapshotHandler({
    url: "https://bzqulgdtfpcmkyaldssy.supabase.co", key: "fixture",
    tokenHash: createHash("sha256").update(token).digest("hex"),
    request: async (url, options) => {
      assert.equal(options.method, "GET");
      assert.equal(url.searchParams.get("warehouse_code"), "eq.VDCG");
      assert.equal(url.searchParams.get("source_type"), "eq.CAPTACAO");
      if (url.searchParams.get("id")) {
        assert.equal(url.searchParams.get("id"), "eq.300");
        return Response.json([{ codigo_material: "300" }]);
      }
      assert.equal(url.searchParams.get("archived"), "eq.false");
      assert.equal(url.searchParams.get("order"), "codigo_material.asc,id.asc");
      if (url.searchParams.get("or")) {
        assert.equal(url.searchParams.get("codigo_material"), "gte.300");
        assert.match(url.searchParams.get("or"), /id\.gt\."300"/);
        return Response.json([row("301")]);
      }
      return Response.json(Array.from({ length: 301 }, (_, i) => row(String(i + 1).padStart(3, "0"))));
    }
  });
  try {
    const path = join(folder, "stock.sqlite");
    await assert.rejects(bootstrapCaptureVdcg(path, token, (url, options) => {
      if (url.searchParams.get("after")) throw new Error("offline");
      return source(new Request(url, options));
    }), /offline/);
    assert.equal(await bootstrapCaptureVdcg(path, token, (url, options) => {
      assert.equal(url.searchParams.get("after"), "300");
      return source(new Request(url, options));
    }), 301);
    assert.equal(await bootstrapCaptureVdcg(path, token, () => assert.fail("Carga já concluída")), 301);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
