import { Buffer } from "node:buffer";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createEdgeServer } from "../server.mjs";

const root = join(homedir(), ".local", "share", "wms-edge");
const data = join(root, "captacao-vdcg-bootstrap");
const pilot = readFileSync(join(root, "data", "internet-vdcg.token"), "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(pilot)) throw new Error("Credencial local inválida.");
const tunnelToken = createHmac("sha256", Buffer.from(pilot, "hex"))
  .update("wms-enderecamento/vdcg/v1/tunnel").digest("hex");

function readStatus() {
  const state = JSON.parse(readFileSync(join(data, "sync-status.json"), "utf8"));
  if (state.ok !== true || !/^(stock|stock-[a-f0-9]{64})\.sqlite$/.test(state.file) ||
      !Number.isSafeInteger(state.positions) || state.positions < 1 ||
      !Number.isFinite(Date.parse(state.confirmedAt)) ||
      Math.abs(Date.now() - Date.parse(state.confirmedAt)) > 300_000) {
    throw new Error("A réplica precisa de uma confirmação recente.");
  }
  return state;
}

const replica = {
  findCapture(kind, sku) {
    if (kind !== "sku") throw new Error("Consulta não autorizada.");
    const state = readStatus();
    const db = new DatabaseSync(join(data, state.file), { readOnly: true });
    try {
      const matches = db.prepare(`
        SELECT id, body FROM stock
        WHERE warehouse = 'VDCG' AND json_extract(body, '$.source_type') = 'CAPTACAO'
          AND json_extract(body, '$.codigo_material') = ?
        ORDER BY id LIMIT 101
      `).all(sku);
      const page = matches.slice(0, 100);
      return {
        rows: page.map(({ body }) => JSON.parse(body)),
        next: matches.length > page.length ? page.at(-1).id : null
      };
    } finally {
      db.close();
    }
  }
};

const server = createEdgeServer({
  replica, token: randomBytes(32).toString("hex"), captureLookup: true, tunnelToken,
  maxCaptureAgeMs: 300_000,
  status: () => {
    try {
      return { sync: "ok", lastSync: readStatus().confirmedAt };
    } catch {
      return { sync: "unavailable", lastSync: null };
    }
  }
});
const handler = server.listeners("request")[0];
server.removeAllListeners("request");
server.on("request", (req, res) => {
  if (req.method === "POST" && req.url === "/capture/tunnel") return handler(req, res);
  res.writeHead(404).end();
});
server.listen(18747, "127.0.0.1", () => console.log("Réplica VDCG disponível apenas pelo túnel cifrado."));
