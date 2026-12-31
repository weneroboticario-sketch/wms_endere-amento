import { DatabaseSync } from "node:sqlite";
import { Buffer } from "node:buffer";
import { setTimeout as wait } from "node:timers/promises";

const endpoint = "https://bzqulgdtfpcmkyaldssy.supabase.co/functions/v1/wms-edge-vdcg-snapshot";

async function readPage(url, token, request, retry) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await request(url, {
        redirect: "error", signal: globalThis.AbortSignal.timeout(15_000),
        headers: { Authorization: "Bearer " + token }
      });
    } catch (error) {
      if (!retry || attempt >= 3) throw error;
    }
    if (response?.ok && response.body) return response;
    if (response && (!retry || attempt >= 3 || ![408, 429, 500, 502, 503, 504].includes(response.status))) {
      throw new Error("Fonte indisponível (HTTP " + response.status + "). Cursor local preservado.");
    }
    await response?.body?.cancel().catch(() => {});
    await wait(1000 * 2 ** attempt);
  }
}

export async function bootstrapCaptureVdcg(path, token, request = fetch, { retry = false, onProgress } = {}) {
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Credencial inválida.");
  const db = new DatabaseSync(path);
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS stock (
        warehouse TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY (warehouse, id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS bootstrap_cursor (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        after_id TEXT NOT NULL, complete INTEGER NOT NULL
      ) STRICT;
      INSERT OR IGNORE INTO bootstrap_cursor VALUES (1, '', 0);
    `);
    const cursor = db.prepare("SELECT after_id, complete FROM bootstrap_cursor WHERE id = 1");
    const update = db.prepare("UPDATE bootstrap_cursor SET after_id = ?, complete = ? WHERE id = 1");
    const insert = db.prepare("INSERT INTO stock VALUES ('VDCG', ?, ?)");
    for (let page = 0; page < 500; page++) {
      const state = cursor.get();
      if (state.complete) return db.prepare("SELECT count(*) AS count FROM stock WHERE warehouse = 'VDCG'").get().count;
      const url = new URL(endpoint);
      url.searchParams.set("after", state.after_id);
      const response = await readPage(url, token, request, retry);
      const parts = [];
      let size = 0;
      for await (const part of response.body) {
        size += part.length;
        if (size > 1_048_576) throw new Error("Página excedeu o limite.");
        parts.push(part);
      }
      const body = JSON.parse(Buffer.concat(parts).toString("utf8"));
      if (body.warehouse !== "VDCG" || body.source !== "CAPTACAO" || body.after !== state.after_id ||
          !Array.isArray(body.rows) || body.rows.length > 300 ||
          body.rows.some((row) => row?.warehouse_code !== "VDCG" || row.source_type !== "CAPTACAO" ||
            row.active !== true || typeof row.id !== "string" || !row.id || row.id === state.after_id) ||
          (body.next !== null && (!body.rows.length || body.next !== body.rows.at(-1).id))) {
        throw new Error("Resposta fora do escopo ou do cursor.");
      }
      db.exec("BEGIN IMMEDIATE");
      try {
        if (cursor.get().after_id !== state.after_id || cursor.get().complete) throw new Error("Outro leitor avançou a carga.");
        for (const row of body.rows) insert.run(row.id, JSON.stringify(row));
        update.run(body.next ?? state.after_id, body.next === null ? 1 : 0);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      if (onProgress) onProgress(db.prepare("SELECT count(*) AS count FROM stock WHERE warehouse = 'VDCG'").get().count);
    }
    throw new Error("Limite de páginas atingido; retome a carga a partir do cursor gravado.");
  } finally {
    db.close();
  }
}
