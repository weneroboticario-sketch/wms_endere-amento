import { DatabaseSync } from "node:sqlite";
import { Buffer } from "node:buffer";
import { openReplica } from "./replica.mjs";
import { applyCaptureDelta, reconcileCapture } from "./captacao-vdcg.mjs";

const endpoint = "https://bzqulgdtfpcmkyaldssy.supabase.co/functions/v1/wms-edge-captacao-vdcg";

export async function refreshCaptureInternet(database, token, request = fetch) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Credencial local inválida.");
  const response = await request(endpoint, {
    redirect: "error", signal: globalThis.AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + token, Accept: "application/json" }
  });
  if (!response.ok || !response.body) throw new Error("Fonte indisponível; a cópia local foi preservada.");
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 131072) throw new Error("Resposta excedeu o limite.");
    chunks.push(chunk);
  }
  const envelope = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  if (envelope.project !== "bzqulgdtfpcmkyaldssy" || envelope.warehouse !== "VDCG" ||
      envelope.source !== "CAPTACAO" || !Array.isArray(envelope.ids) ||
      envelope.ids.length < 1 || envelope.ids.length > 25 || !Array.isArray(envelope.rows) ||
      new Set(envelope.ids).size !== envelope.ids.length ||
      envelope.rows.some((row) => !envelope.ids.includes(row?.id))) {
    throw new Error("Resposta fora do escopo.");
  }
  const replica = openReplica(database, "VDCG");
  let from;
  try { from = replica.cursor(); } finally { replica.close(); }
  const db = new DatabaseSync(database, { readOnly: true });
  let previous;
  try {
    previous = db.prepare("SELECT body FROM stock WHERE warehouse = ?").all("VDCG").map(({ body }) => JSON.parse(body));
  } finally { db.close(); }
  if (previous.some((row) => !envelope.ids.includes(row.id))) throw new Error("Escopo alterado; reconciliação necessária.");
  const events = reconcileCapture(previous, envelope.rows, from);
  return { checkpoint: applyCaptureDelta(database, { from, events }), changed: events.length };
}
