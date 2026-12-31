import test from "node:test";
import assert from "node:assert/strict";
import { openReplica } from "../edge-server/sync/replica.mjs";
import { pullChanges } from "../edge-server/sync/pull.mjs";

const source = "CAPTACAO";
const warehouse = "VDCG";
const fakeEvent = (sequence, sourceType = source) => ({
  sequence, warehouse, id: String(sequence), operation: "upsert",
  row: {
    id: String(sequence), warehouse_code: warehouse, source_type: sourceType,
    codigo_material: "SKU-FICTICIO", codigo_endereco: "R01"
  }
});

test("replica keeps the committed cursor after a connection loss and rejects another source", async () => {
  const replica = openReplica(":memory:", warehouse);
  const config = { url: "https://example.test/feed", warehouse, source, token: "test" };
  const page = (after, events, more = false) => Response.json({ warehouse, source, after, events, more });
  try {
    await assert.rejects(pullChanges(replica, config, async (url) => {
      if (url.searchParams.get("after") === "0") return page(0, [fakeEvent(1)], true);
      throw new Error("Conexão interrompida");
    }), /interrompida/);
    assert.equal(replica.cursor(), 1);
    await assert.rejects(pullChanges(replica, config, async () => page(1, [fakeEvent(2, "LOJA")])),
      /fora da Captação/);
    assert.equal(replica.cursor(), 1);
    await pullChanges(replica, config, async (url) => {
      assert.equal(url.searchParams.get("after"), "1");
      return page(1, [fakeEvent(2)]);
    });
    replica.apply([fakeEvent(3, "LOJA")]);
    assert.deepEqual(replica.findCapture("sku", "SKU-FICTICIO").rows.map(({ id }) => id), ["1", "2"]);
    assert.deepEqual(replica.findCapture("location", "R01", "1").rows.map(({ id }) => id), ["2"]);
  } finally {
    replica.close();
  }
});
