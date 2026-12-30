import { Buffer } from "node:buffer";
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { consumeCaptureInbox } from "../edge-server/sync/capture-inbox.mjs";
import { openReplica } from "../edge-server/sync/replica.mjs";

test("retoma pacote após transferência incompleta e rejeita assinatura divergente", async () => {
  const directory = await mkdtemp(join(tmpdir(), "wms-inbox-"));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const replica = join(directory, "pilot.sqlite");
  const options = {
    directory, replica, publicKey,
    decrypt: async (bytes) => JSON.parse(bytes.toString("utf8"))
  };
  const packet = (from) => {
    const id = "p-" + from;
    return JSON.stringify({
      from, project: "bzqulgdtfpcmkyaldssy", warehouse: "VDCG", source: "CAPTACAO",
      events: [{ sequence: from + 1, warehouse: "VDCG", id, operation: "upsert", row: {
        id, warehouse_code: "VDCG", source_type: "CAPTACAO", codigo_material: "01314",
        codigo_endereco: "A", total_fisico: "1", total_alocado: "0", total_disponivel: "1", updated_at: "2026-12-30"
      } }]
    });
  };
  const publish = async (from, withSignature) => {
    const path = join(directory, "wms-vdcg-" + String(from).padStart(12, "0") + ".json.age");
    const payload = Buffer.from(packet(from));
    await writeFile(path, payload);
    if (withSignature) await writeFile(path + ".sig", sign(null, payload, privateKey));
    return path;
  };
  try {
    await publish(0, true);
    await publish(1, false);
    assert.deepEqual(await consumeCaptureInbox(options), { processed: 1, checkpoint: 1 });
    const second = await publish(1, true);
    assert.deepEqual(await consumeCaptureInbox(options), { processed: 2, checkpoint: 2 });
    await writeFile(second, "modificado");
    await assert.rejects(consumeCaptureInbox(options), /assinatura/);
    const check = openReplica(replica, "VDCG");
    try { assert.equal(check.cursor(), 2); } finally { check.close(); }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
