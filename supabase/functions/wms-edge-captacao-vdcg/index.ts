import { createCaptureHandler } from "./handler.mjs";

try {
  Deno.serve(createCaptureHandler({
    url: Deno.env.get("SUPABASE_URL"),
    key: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    tokenHash: Deno.env.get("WMS_EDGE_VDCG_TOKEN_SHA256"),
    ids: JSON.parse(Deno.env.get("WMS_EDGE_VDCG_IDS") ?? "[]")
  }));
} catch {
  Deno.serve(() => Response.json({ error: "Piloto indisponível." }, { status: 503 }));
}
