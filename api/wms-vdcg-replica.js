import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { openQuery, sealQuery } from "../edge-server/sealed-query.mjs";

const project = "https://bzqulgdtfpcmkyaldssy.supabase.co";

function hasUserSession(authorization) {
  if (typeof authorization !== "string" || authorization.length > 4103) return false;
  const match = /^Bearer [\w-]+\.([\w-]+)\.[\w-]+$/.exec(authorization);
  if (!match) return false;
  try {
    const claims = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    // PostgREST verifies the signature and enforces row access on the same token.
    return claims?.role === "authenticated" && typeof claims.sub === "string" && claims.sub.length > 0;
  } catch {
    return false;
  }
}

export function createReplicaGateway(env, request = fetch) {
  return async function handler(req, res) {
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method !== "GET") return res.status(405).json({ error: "Somente leitura." });
    if (env.WMS_VDCG_REPLICA_ENABLED !== "true" || !env.WMS_VDCG_REPLICA_ORIGIN ||
        !/^[a-f0-9]{64}$/.test(env.WMS_VDCG_REPLICA_TOKEN ?? "")) {
      return res.status(503).json({ error: "Réplica indisponível." });
    }
    const authorization = req.headers.authorization;
    if (!hasUserSession(authorization)) {
      return res.status(401).json({ error: "Sessão necessária." });
    }
    const sku = req.query?.sku;
    if (typeof sku !== "string" || !/^[0-9]{1,20}$/.test(sku)) {
      return res.status(400).json({ error: "SKU inválido." });
    }
    try {
      const origin = new URL(env.WMS_VDCG_REPLICA_ORIGIN);
      const key = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;
      if (origin.protocol !== "https:" || origin.href !== origin.origin + "/" || !key) {
        return res.status(503).json({ error: "Réplica indisponível." });
      }
      const scope = new URL("/rest/v1/wms_stock_positions", project);
      const canonical = sku.replace(/^0+(?=\d)/, "");
      const aliases = new Set([sku, canonical]);
      for (let width = canonical.length + 1; width <= 8; width++) aliases.add(canonical.padStart(width, "0"));
      scope.search = new URLSearchParams({
        select: "id", warehouse_code: "eq.VDCG", source_type: "eq.CAPTACAO",
        active: "eq.true", archived: "eq.false", codigo_material: "in.(" + [...aliases].join(",") + ")", limit: "101"
      }).toString();
      const target = new URL("/capture/tunnel", origin);
      const signal = globalThis.AbortSignal.timeout(1800);
      const permitted = await request(scope, { headers: { apikey: key, Authorization: authorization }, signal, redirect: "error" });
      if (!permitted.ok) return res.status(403).json({ error: "Consulta indisponível para esta sessão." });
      const ids = await permitted.json();
      if (!Array.isArray(ids) || !ids.length || ids.length > 100) {
        return res.status(503).json({ error: "Use a consulta oficial." });
      }
      const id = randomUUID();
      const tunnelToken = env.WMS_VDCG_REPLICA_TOKEN;
      const response = await request(target, {
        method: "POST",
        headers: { "Content-Type": "text/plain", "ngrok-skip-browser-warning": "1" },
        body: sealQuery({ id, sku, at: Date.now() }, tunnelToken, "request"), signal, redirect: "error"
      });
      if (!response.ok || !response.body) return res.status(503).json({ error: "Réplica indisponível." });
      let bytes = 0;
      const chunks = [];
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 262144) return res.status(503).json({ error: "Página excedeu o limite." });
        chunks.push(chunk);
      }
      const envelope = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const decoded = openQuery(envelope.sealed, tunnelToken, "response");
      if (decoded.id !== id) return res.status(503).json({ error: "Resposta do túnel incompatível." });
      const snapshot = decoded.snapshot;
      const age = Date.now() - Date.parse(snapshot.lastSync);
      const allowed = new Set(ids.map(({ id }) => id));
      if (snapshot.warehouse !== "VDCG" || snapshot.source !== "CAPTACAO" || snapshot.next !== null ||
          !Number.isFinite(age) || age < -30_000 || age > 300_000 ||
          !Array.isArray(snapshot.rows) || snapshot.rows.length !== allowed.size ||
          new Set(snapshot.rows.map((row) => row?.id)).size !== allowed.size ||
          snapshot.rows.some((row) => !allowed.has(row?.id) || row.warehouse_code !== "VDCG" ||
            row.source_type !== "CAPTACAO" || row.codigo_material !== sku || row.active !== true)) {
        return res.status(503).json({ error: "Use a consulta oficial." });
      }
      return res.status(200).json({ rows: snapshot.rows, asOf: snapshot.lastSync });
    } catch {
      return res.status(503).json({ error: "Réplica indisponível." });
    }
  };
}

export default createReplicaGateway(process.env);
