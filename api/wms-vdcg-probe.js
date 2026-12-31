import { createReplicaGateway } from "./wms-vdcg-replica.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const key = process.env.WMS_VDCG_SYNTHETIC_TEST_KEY;
  const origin = process.env.WMS_VDCG_SYNTHETIC_TEST_ORIGIN;
  if (req.method !== "GET" || process.env.VERCEL_ENV !== "preview" ||
      !/^[a-f0-9]{64}$/.test(key ?? "") ||
      !/^https:\/\/[a-z0-9-]+\.ngrok-free\.(dev|app)$/.test(origin ?? "")) {
    return res.status(404).json({ ok: false });
  }
  let accepted = false;
  const gateway = createReplicaGateway({
    WMS_VDCG_REPLICA_ENABLED: "true", WMS_VDCG_REPLICA_ORIGIN: origin,
    WMS_VDCG_REPLICA_TOKEN: key, SUPABASE_ANON_KEY: "synthetic"
  }, (url, options) => url.hostname.endsWith(".supabase.co")
    ? Response.json([{ id: "wms-synthetic-tunnel-vdcg" }])
    : fetch(url, options));
  await gateway({ method: "GET", query: { sku: "999999999991" }, headers: {
    authorization: "Bearer synthetic.eyJyb2xlIjoiYXV0aGVudGljYXRlZCIsInN1YiI6InN5bnRoZXRpYyJ9.synthetic"
  } }, {
    setHeader() {},
    status(code) { accepted = code === 200; return this; },
    json(body) {
      accepted = accepted && body.rows?.length === 1 &&
        body.rows[0].id === "wms-synthetic-tunnel-vdcg" && body.rows[0].total_disponivel === 7;
    }
  });
  return res.status(accepted ? 200 : 503).json({ ok: accepted, mode: "synthetic-vdcg" });
}
