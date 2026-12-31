import { Buffer } from "node:buffer";
import { setInterval, clearInterval } from "node:timers";
import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { openReplica } from "./sync/replica.mjs";
import { pullChanges } from "./sync/pull.mjs";
import { backupReplica } from "./backup/replica.mjs";
import { openQuery, sealQuery } from "./sealed-query.mjs";

export function createEdgeServer({
  replica, token, status, captureLookup = false, maxCaptureAgeMs = 900_000, tunnelToken
}) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) throw new Error("Token local inválido.");
  const expected = Buffer.from("Bearer " + token);
  return createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (request, response) => {
    const send = (http, value) => {
      response.writeHead(http, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      response.end(JSON.stringify(value));
    };
    if (request.url === "/capture/tunnel" && request.method === "POST" && captureLookup && tunnelToken) {
      try {
        let size = 0;
        const chunks = [];
        for await (const part of request) {
          size += part.length;
          if (size > 4096) return send(413, { error: "Mensagem excedeu o limite." });
          chunks.push(part);
        }
        const query = openQuery(Buffer.concat(chunks).toString("utf8"), tunnelToken, "request");
        if (!/^[a-f0-9-]{36}$/.test(query.id ?? "") || !/^\d{1,20}$/.test(query.sku ?? "") ||
            !Number.isSafeInteger(query.at) || Math.abs(Date.now() - query.at) > 30_000) {
          return send(400, { error: "Consulta inválida." });
        }
        const { sync, lastSync } = status();
        if (sync !== "ok" || !lastSync || Date.now() - Date.parse(lastSync) > maxCaptureAgeMs) {
          return send(503, { error: "Réplica indisponível." });
        }
        const snapshot = { warehouse: "VDCG", source: "CAPTACAO", lastSync,
          ...replica.findCapture("sku", query.sku) };
        return send(200, { sealed: sealQuery({ id: query.id, snapshot }, tunnelToken, "response") });
      } catch {
        return send(401, { error: "Consulta indisponível." });
      }
    }
    const actual = Buffer.from(request.headers.authorization ?? "");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return send(401, { error: "Acesso negado." });
    if (request.method !== "GET") return send(405, { error: "Somente leitura." });
    let url;
    try { url = new URL(request.url, "http://127.0.0.1"); } catch { return send(400, { error: "Requisição inválida." }); }
    if (url.pathname === "/health") return send(200, { ...status(), cursor: replica.cursor() });
    if (captureLookup && url.pathname === "/capture/positions") {
      const sku = url.searchParams.get("sku");
      const location = url.searchParams.get("location");
      const after = url.searchParams.get("after") ?? "";
      const value = sku ?? location;
      if ((sku !== null && location !== null) || !value?.trim() ||
          value.length > 160 || after.length > 160) {
        return send(400, { error: "Informe um SKU ou um endereço válido." });
      }
      const { sync, lastSync } = status();
      if (sync !== "ok" || !lastSync || Date.now() - Date.parse(lastSync) > maxCaptureAgeMs) {
        return send(503, { error: "Réplica indisponível." });
      }
      return send(200, {
        warehouse: "VDCG", source: "CAPTACAO", checkpoint: replica.cursor(), lastSync,
        ...replica.findCapture(sku === null ? "location" : "sku", value.trim(), after)
      });
    }
    if (url.pathname !== "/position") return send(404, { error: "Rota inexistente." });
    const id = url.searchParams.get("id");
    if (!id || id.length > 160) return send(400, { error: "Identificador inválido." });
    const row = replica.get(id);
    return row ? send(200, { source: "replica-local", row }) : send(404, { error: "Posição indisponível na réplica." });
  });
}

async function run() {
  const data = process.env.WMS_EDGE_DATA;
  if (!data) throw new Error("Diretório privado obrigatório.");
  const config = JSON.parse(await readFile(join(data, "config.json"), "utf8"));
  const token = (await readFile(join(data, "api.token"), "utf8")).trim();
  const database = join(data, "stock.sqlite");
  const replica = openReplica(database, config.warehouse);
  const state = { status: "ok", sync: "disabled", backup: "disabled", lastSync: null, lastBackup: null };
  const captureLookup = config.warehouse === "VDCG" && config.pull?.source === "CAPTACAO";
  const interval = config.intervalMs ?? 300_000;
  if (!Number.isSafeInteger(interval) || interval < 60_000 || interval > 86_400_000) throw new Error("Intervalo inválido.");
  const server = createEdgeServer({
    replica, token, status: () => ({ ...state }), captureLookup, maxCaptureAgeMs: interval * 3,
    tunnelToken: captureLookup && config.tunnel?.enabled === true
      ? (await readFile(join(data, "tunnel.token"), "utf8")).trim() : undefined
  });
  let busy = false;
  let stopped = false;
  async function tick() {
    if (stopped || busy) return;
    busy = true;
    try {
      if (config.pull?.enabled === true) {
        try {
          const key = (await readFile(join(data, "pull.token"), "utf8")).trim();
          let caughtUp = false;
          await pullChanges(replica, {
            url: config.pull.url, warehouse: config.warehouse, token: key, source: config.pull.source,
            onCaughtUp: () => { caughtUp = true; }
          });
          state.sync = caughtUp ? "ok" : "catching_up";
          if (caughtUp) state.lastSync = new Date().toISOString();
        } catch { state.sync = "degraded"; }
      }
      if (config.backup?.enabled === true && (!state.lastBackup || Date.now() - Date.parse(state.lastBackup) >= 86_400_000)) {
        try {
          await backupReplica({ database, directory: join(data, "backups"), recipient: config.backup.recipient });
          state.backup = "ok";
          state.lastBackup = new Date().toISOString();
        } catch { state.backup = "degraded"; }
      }
    } finally { busy = false; }
  }
  const timer = setInterval(tick, interval);
  server.listen(config.port ?? 8686, "127.0.0.1", () => { void tick(); });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      stopped = true;
      clearInterval(timer);
      server.close(() => process.exit(0));
    });
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch(() => { console.error("Falha ao iniciar WMS Edge. Verifique a configuração local."); process.exitCode = 1; });
}
