const projectUrl = "https://bzqulgdtfpcmkyaldssy.supabase.co";
const warehouse = "VDCG";
const source = "CAPTACAO";

export function createVdcgFeedHandler({ url, serviceKey, tokenHash, request = fetch }) {
  if (url !== projectUrl || !serviceKey || !/^[a-f0-9]{64}$/.test(tokenHash ?? "")) {
    throw new Error("Configuração da fonte VDCG inválida.");
  }
  const reply = (body, status = 200) => globalThis.Response.json(body, {
    status, headers: { "Cache-Control": "no-store" }
  });
  return async (incoming) => {
    if (incoming.method !== "GET") return reply({ error: "Somente leitura." }, 405);
    const token = incoming.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!token) return reply({ error: "Acesso negado." }, 401);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256",
      new globalThis.TextEncoder().encode(token)));
    let mismatch = 0;
    for (let i = 0; i < digest.length; i++) mismatch |= digest[i] ^ Number.parseInt(tokenHash.slice(i * 2, i * 2 + 2), 16);
    if (mismatch) return reply({ error: "Acesso negado." }, 401);

    const params = new URL(incoming.url).searchParams;
    const rawCursor = params.get("after") ?? "";
    const rawLimit = params.get("limit") ?? "";
    const after = Number(rawCursor);
    const limit = Number(rawLimit);
    if (params.get("warehouse") !== warehouse || !/^\d+$/.test(rawCursor) ||
        !/^\d+$/.test(rawLimit) || !Number.isSafeInteger(after) || limit < 1 || limit > 500) {
      return reply({ error: "Escopo ou paginação inválidos." }, 400);
    }
    const endpoint = new URL("/rest/v1/rpc/wms_edge_vdcg_positions_page", url);
    endpoint.searchParams.set("p_after", rawCursor);
    endpoint.searchParams.set("p_limit", String(limit + 1));
    try {
      const result = await request(endpoint, {
        method: "GET", redirect: "error", signal: globalThis.AbortSignal.timeout(8000),
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey }
      });
      if (!result.ok) return reply({ error: "Fonte temporariamente indisponível." }, 503);
      const events = await result.json();
      if (!Array.isArray(events) || events.length > limit + 1 ||
          events.some((event, index) => event?.warehouse !== warehouse ||
            event.sequence !== after + index + 1 || !Number.isSafeInteger(event.sequence) ||
            typeof event.id !== "string" || !event.id ||
            !["upsert", "delete"].includes(event.operation) ||
            (event.operation === "delete" && event.row !== null) ||
            (event.operation === "upsert" && (event.row?.warehouse_code !== warehouse ||
              event.row?.source_type !== source || event.row?.id !== event.id)))) {
        return reply({ error: "Página fora do escopo ou do cursor." }, 502);
      }
      return reply({ warehouse, source, after, more: events.length > limit, events: events.slice(0, limit) });
    } catch {
      return reply({ error: "Fonte temporariamente indisponível." }, 503);
    }
  };
}
