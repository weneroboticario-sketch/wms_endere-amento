import { createClient } from "@supabase/supabase-js";
import { fetchWithDeadline } from "./auth.js";

export function createWmsSupabaseClient(url, key, { boundedAuth = false } = {}) {
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: "wms-supabase-auth"
    },
    global: {
      ...(boundedAuth ? {
        fetch(input, options = {}) {
          const url = new URL(typeof input === "string" ? input : input.url || input.href);
          if (!url.pathname.startsWith("/auth/v1/")) return globalThis.fetch(input, options);
          return fetchWithDeadline(input, options, 10000);
        }
      } : {}),
      headers: { "x-client-info": "wms-enderecamento/1.1" }
    }
  });
}
