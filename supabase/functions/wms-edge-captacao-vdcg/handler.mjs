const project = "https://bzqulgdtfpcmkyaldssy.supabase.co";
const columns = "id,warehouse_code,source_type,codigo_material,codigo_endereco,total_fisico,total_alocado,total_disponivel,updated_at";

export function createCaptureHandler({ url, key, tokenHash, ids, request = fetch }) {
  if (url !== project || !key || !/^[a-f0-9]{64}$/.test(tokenHash ?? "") ||
      !Array.isArray(ids) || ids.length < 1 || ids.length > 25 ||
      new Set(ids).size !== ids.length || ids.some((id) => !/^[A-Za-z0-9_-]{1,160}$/.test(id))) {
    throw new Error("Configuração do piloto inválida.");
  }
  const allowed = new Set(ids);
  const respond = (body, status = 200, extra = {}) => globalThis.Response.json(body, {
    status, headers: { "Cache-Control": "no-store", ...extra }
  });
  return async (incoming) => {
    if (incoming.method !== "GET") return respond({ error: "Método indisponível." }, 405, { Allow: "GET" });
    const token = incoming.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) return respond({ error: "Acesso negado." }, 401);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", new globalThis.TextEncoder().encode(token)));
    let mismatch = 0;
    for (let i = 0; i < digest.length; i++) mismatch |= digest[i] ^ Number.parseInt(tokenHash.slice(i * 2, i * 2 + 2), 16);
    if (mismatch) return respond({ error: "Acesso negado." }, 401);
    const target = new URL("/rest/v1/wms_stock_positions", url);
    target.search = new URLSearchParams({
      select: columns, warehouse_code: "eq.VDCG", source_type: "eq.CAPTACAO",
      active: "eq.true", id: "in.(" + ids.join(",") + ")", limit: String(ids.length), order: "id.asc"
    }).toString();
    try {
      const response = await request(target, {
        method: "GET", redirect: "error", signal: globalThis.AbortSignal.timeout(8000),
        headers: { apikey: key, Authorization: "Bearer " + key }
      });
      if (!response.ok) return respond({ error: "Fonte temporariamente indisponível." }, 503);
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > ids.length || new Set(rows.map((row) => row?.id)).size !== rows.length ||
          rows.some((row) => row?.warehouse_code !== "VDCG" || row.source_type !== "CAPTACAO" || !allowed.has(row.id))) {
        return respond({ error: "Resposta fora do escopo." }, 502);
      }
      return respond({ project: "bzqulgdtfpcmkyaldssy", warehouse: "VDCG", source: "CAPTACAO", ids: [...ids].sort(), rows });
    } catch {
      return respond({ error: "Fonte temporariamente indisponível." }, 503);
    }
  };
}
