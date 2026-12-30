import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openReplica } from "../edge-server/sync/replica.mjs";

const upsert = (sequence, id, warehouse = "VDCG") => ({
  sequence, id, warehouse, operation: "upsert", row: { id, warehouse_code: warehouse, sku: "01314" }
});

test("réplica retoma, ignora replay e persiste exclusão e checkpoint", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wms-edge-sync-"));
  let replica;
  try {
    const path = join(folder, "replica.sqlite");
    replica = openReplica(path, "VDCG");
    assert.equal(replica.apply([upsert(1, "a")]), 1);
    replica.close();
    replica = openReplica(path, "VDCG");
    assert.equal(replica.cursor(), 1);
    assert.equal(replica.get("a").sku, "01314");
    assert.equal(replica.apply([upsert(1, "a"), { sequence: 2, id: "a", warehouse: "VDCG", operation: "delete" }]), 2);
    assert.equal(replica.get("a"), null);
  } finally {
    replica?.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test("réplica reverte o lote inteiro em lacuna, desordem ou depósito indevido", () => {
  const replica = openReplica(":memory:", "VDCG");
  try {
    assert.throws(() => replica.apply([upsert(1, "a"), upsert(3, "b")]), /Lacuna/);
    assert.throws(() => replica.apply([upsert(1, "a"), upsert(1, "b")]), /fora de ordem/);
    assert.throws(() => replica.apply([upsert(1, "a"), upsert(2, "b", "VDAR")]), /outro depósito/);
    assert.equal(replica.cursor(), 0);
    assert.equal(replica.get("a"), null);
  } finally {
    replica.close();
  }
});
