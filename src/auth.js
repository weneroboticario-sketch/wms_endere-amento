const DEFAULT_AUTH_DOMAIN = "wms.local";

export async function retryLoginLookup(lookup, isTransient, wait) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      const result = await lookup();
      if (attempt > 0 || !result.error || !isTransient(result.error, result.status)) return result;
    } catch (error) {
      if (attempt > 0 || !isTransient(error)) throw error;
    }
    await wait(500);
  }
}

export function normalizeAuthIdentifier(value) {
  return String(value || "").replace(/\s+/g, "").trim().toLowerCase();
}

export function syntheticEmailFor(identifier, domain) {
  const normalized = normalizeAuthIdentifier(identifier);
  if (!normalized) return "";
  if (normalized.includes("@")) return normalized;
  const safeLocalPart = normalized.replace(/[^a-z0-9._+-]/g, "-");
  return `${safeLocalPart}@${String(domain || DEFAULT_AUTH_DOMAIN).trim().toLowerCase()}`;
}

export function normalizeRecoveryEmail(value) {
  return String(value || "").replace(/\s+/g, "").trim().toLowerCase();
}

export function isDeliverableRecoveryEmail(value) {
  const email = normalizeRecoveryEmail(value);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && !email.endsWith(".local");
}

export async function signInWithUsername(client, username, password, domain) {
  return client.auth.signInWithPassword({
    email: syntheticEmailFor(username, domain),
    password: String(password || "")
  });
}

export async function getCurrentAuthSession(client) {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session || null;
}

export async function refreshCurrentAuthSession(client) {
  const { data, error } = await client.auth.refreshSession();
  if (error) throw error;
  return data.session || null;
}

export async function signOutAuthSession(client) {
  const { error } = await client.auth.signOut({ scope: "local" });
  if (error) throw error;
}

export async function changeOwnPassword(client, password) {
  const { data, error } = await client.auth.updateUser({ password: String(password || "") });
  if (error) throw error;
  return data.user;
}

export async function requestPasswordRecovery(client, email, redirectTo) {
  const normalizedEmail = normalizeRecoveryEmail(email);
  const { data, error } = await client.auth.resetPasswordForEmail(normalizedEmail, {
    redirectTo: String(redirectTo || "")
  });
  if (error) throw error;
  return data;
}

export async function invokeUserAdministration(client, payload) {
  const { data, error } = await client.functions.invoke("manage-wms-user", { body: payload });
  if (error) throw error;
  if (!data || data.ok !== true) throw new Error((data && data.error) || "Falha ao administrar usuario.");
  return data;
}

export const AUTH_EMAIL_DOMAIN = String((import.meta.env && import.meta.env.VITE_AUTH_EMAIL_DOMAIN) || DEFAULT_AUTH_DOMAIN).trim().toLowerCase();

/** Bound a read query even on older mobile browsers lacking AbortSignal.timeout. */
export async function queryWithDeadline(query, milliseconds, platform = globalThis) {
  const controller = typeof platform.AbortController === "function" ? new platform.AbortController() : null;
  let timer;
  try {
    const deadline = new Promise((_, reject) => {
      timer = platform.setTimeout(() => {
        if (controller) controller.abort();
        reject(new Error("Tempo limite ao conectar com o WMS. Tente novamente."));
      }, milliseconds);
    });
    const request = controller && typeof query.abortSignal === "function" ? query.abortSignal(controller.signal) : query;
    return await Promise.race([Promise.resolve(request), deadline]);
  } finally {
    if (timer !== undefined) platform.clearTimeout(timer);
  }
}

/** Do not depend on AbortSignal.timeout/any (unavailable in older mobile browsers). */
export async function fetchWithDeadline(input, options = {}, milliseconds = 10000, platform = globalThis) {
  const signal = options.signal || input?.signal;
  const controller = typeof platform.AbortController === "function" ? new platform.AbortController() : null;
  const forwardAbort = () => controller?.abort();
  let timer;
  try {
    if (signal?.aborted) forwardAbort();
    else signal?.addEventListener("abort", forwardAbort, { once: true });
    const deadline = new Promise((_, reject) => {
      timer = platform.setTimeout(() => {
        reject(new Error("Tempo limite ao conectar com o WMS. Tente novamente."));
        controller?.abort();
      }, milliseconds);
    });
    return await Promise.race([
      platform.fetch(input, { ...options, ...(controller ? { signal: controller.signal } : {}) }),
      deadline
    ]);
  } finally {
    platform.clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

/** Resolve the existing public login RPC without loading a stale persisted Auth session. */
export async function lookupLoginEmail(url, publicKey, identifier, platform = globalThis) {
  const headers = { apikey: publicKey, "Content-Type": "application/json" };
  // Legacy anon JWTs can be sent as Bearer; publishable keys belong only in apikey.
  if (publicKey.startsWith("eyJ")) headers.Authorization = "Bearer " + publicKey;
  const response = await fetchWithDeadline(new URL("/rest/v1/rpc/wms_resolve_login_email", url).href, {
    method: "POST", headers, credentials: "omit", cache: "no-store",
    body: JSON.stringify({ p_identifier: identifier })
  }, 10000, platform);
  if (!response.ok) return { data: null, error: { status: response.status, message: "Falha HTTP na consulta de login." }, status: response.status };
  const data = await response.json();
  if (data !== null && typeof data !== "string") return { data: null, error: { status: 502, message: "Resposta inválida na consulta de login." }, status: 502 };
  return { data, error: null, status: response.status };
}
