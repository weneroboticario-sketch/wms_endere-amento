import { createVdcgFeedHandler } from "./handler.mjs";

const settings = {
  url: Deno.env.get("SUPABASE_URL"),
  serviceKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  tokenHash: Deno.env.get("WMS_EDGE_VDCG_FEED_TOKEN_SHA256"),
};

Deno.serve(Deno.env.get("WMS_EDGE_VDCG_FEED_ENABLED") === "true"
  ? createVdcgFeedHandler(settings)
  : () => Response.json({ error: "Fonte indisponível." }, { status: 503 }));
