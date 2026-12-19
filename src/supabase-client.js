import { createClient } from "@supabase/supabase-js";
import { createBoundedAuthFetch, installTimeoutCompatibility } from "./network-deadline.js";

export function createWmsSupabaseClient(url, key, { boundedAuth = false } = {}) {
  if (boundedAuth) installTimeoutCompatibility();
  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: "wms-supabase-auth"
    },
    global: {
      ...(boundedAuth ? { fetch: createBoundedAuthFetch() } : {}),
      headers: { "x-client-info": "wms-enderecamento/1.1" }
    }
  });
}
