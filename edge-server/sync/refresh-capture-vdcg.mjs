import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { bootstrapCaptureVdcg } from "./bootstrap-capture-vdcg.mjs";

const endpoint = "https://bzqulgdtfpcmkyaldssy.supabase.co/functions/v1/wms-edge-vdcg-snapshot?manifest=1";

export function inspectCaptureReplica(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    if (db.prepare("SELECT complete FROM bootstrap_cursor WHERE id = 1").get()?.complete !== 1) {
      throw new Error("Carga incompleta.");
    }
    const hash = createHash("sha256");
    let positions = 0;
    for (const entry of db.prepare("SELECT warehouse,id,body FROM stock ORDER BY id COLLATE BINARY").iterate()) {
      const row = JSON.parse(entry.body);
      if (entry.warehouse !== "VDCG" || row.warehouse_code !== "VDCG" ||
          row.source_type !== "CAPTACAO" || row.id !== entry.id || row.active !== true) {
        throw new Error("Registro fora do escopo da réplica.");
      }
      if (positions++) hash.update("\n");
      hash.update([row.id, row.codigo_material, row.nome_material, row.codigo_endereco,
        row.total_fisico, row.total_alocado, row.total_disponivel, row.estacao, row.rack,
        row.linha, row.coluna, row.is_sellable, row.batch_id, row.last_seen_batch_id,
        row.created_at == null ? "" : Date.parse(row.created_at),
        row.updated_at == null ? "" : Date.parse(row.updated_at)].join("\x1f"));
    }
    return { positions, content_hash: hash.digest("hex") };
  } finally {
    db.close();
  }
}

async function readManifest(token, request) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Credencial inválida.");
  const response = await request(endpoint, {
    headers: { Authorization: "Bearer " + token }, redirect: "error",
    signal: globalThis.AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("Manifesto indisponível (HTTP " + response.status + ").");
  const value = await response.json();
  if (value.warehouse !== "VDCG" || value.source !== "CAPTACAO" ||
      !Number.isSafeInteger(value.positions) || value.positions < 0 ||
      !/^[a-f0-9]{64}$/.test(value.content_hash ?? "")) throw new Error("Manifesto inválido.");
  return value;
}

function matches(a, b) {
  return a.positions === b.positions && a.content_hash === b.content_hash;
}

export async function refreshCaptureReplica({ path, stagingPath, token }, request = fetch) {
  const before = await readManifest(token, request);
  if (matches(inspectCaptureReplica(path), before)) {
    return { path, positions: before.positions, confirmedAt: new Date().toISOString() };
  }
  const staged = stagingPath(before.content_hash);
  await bootstrapCaptureVdcg(staged, token, request, { retry: true });
  const after = await readManifest(token, request);
  if (!matches(before, after) || !matches(inspectCaptureReplica(staged), after)) {
    throw new Error("A origem mudou durante a carga; a réplica publicada foi preservada.");
  }
  return { path: staged, positions: after.positions, confirmedAt: new Date().toISOString() };
}
