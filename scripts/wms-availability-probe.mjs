import { Buffer } from "node:buffer";
import { pathToFileURL } from "node:url";

const site = "https://wms-endere-amento.vercel.app";
const project = "https://bzqulgdtfpcmkyaldssy.supabase.co";

function publicKeyType(key) {
  if (typeof key !== "string") return null;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return "publishable";
  if (!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString("utf8"));
    return parsed.role === "anon" ? "anon" : null;
  } catch {
    return null;
  }
}

export async function checkWmsAvailability(request = fetch) {
  const checks = [];
  async function probe(component, url, options = {}, read = null) {
    const start = performance.now();
    try {
      const response = await request(url, {
        ...options, signal: globalThis.AbortSignal.timeout(8000), redirect: "error", cache: "no-store"
      });
      const check = { component, http: response.status, ok: response.ok, latency_ms: 0 };
      checks.push(check);
      try {
        if (response.ok && read) {
          const value = await response.json();
          if (!read(value)) check.ok = false;
          return value;
        }
        return null;
      } catch {
        check.ok = false;
        check.error = "resposta inválida ou incompleta";
        return null;
      } finally {
        check.latency_ms = Math.round(performance.now() - start);
      }
    } catch {
      checks.push({ component, http: null, ok: false, latency_ms: Math.round(performance.now() - start),
        error: "sem resposta HTTP no prazo ou erro de conexão" });
      return null;
    }
  }

  const config = await probe("vercel_config", site + "/api/supabase-config", {}, value =>
    value?.configured === true && value.url === project && Boolean(publicKeyType(value.key)));
  const type = config?.configured === true && config.url === project ? publicKeyType(config.key) : null;
  const headers = type ? { apikey: config.key } : {};
  const probes = [probe("supabase_auth", project + "/auth/v1/health", { headers })];
  if (type) {
    const lookupHeaders = { ...headers, "Content-Type": "application/json" };
    if (type === "anon") lookupHeaders.Authorization = "Bearer " + config.key;
    probes.push(probe("supabase_login_lookup", project + "/rest/v1/rpc/wms_resolve_login_email", {
      method: "POST", headers: lookupHeaders,
      body: JSON.stringify({ p_identifier: "wms-healthcheck-nonexistent" })
    }, value => value === null));
  } else {
    checks.push({ component: "supabase_login_lookup", http: null, ok: false, latency_ms: null,
      error: "configuração pública do WMS indisponível ou incompatível" });
  }
  await Promise.all(probes);
  return checks;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const checks = await checkWmsAvailability();
  for (const check of checks) console.log(JSON.stringify(check));
  if (checks.some(check => !check.ok)) process.exitCode = 1;
}
