const project = "https://bzqulgdtfpcmkyaldssy.supabase.co";
const columns = "id,warehouse_code,source_type,batch_id,codigo_material,nome_material,total_fisico,total_alocado,total_disponivel,estacao,rack,linha,coluna,codigo_endereco,active,is_sellable,last_seen_batch_id,created_at,updated_at";

export function createSnapshotHandler({ url, key, tokenHash, request = fetch }) {
  if (url !== project || !key || !/^[a-f0-9]{64}$/.test(tokenHash ?? "")) throw new Error("Configuração inválida.");
  const reply = (body, status = 200) => globalThis.Response.json(body, {
    status, headers: { "Cache-Control": "no-store" }
  });
  return async (incoming) => {
    if (incoming.method !== "GET") return reply({ error: "Somente leitura." }, 405);
    const bearer = incoming.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    if (!bearer) return reply({ error: "Acesso negado." }, 401);
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest(
      "SHA-256", new globalThis.TextEncoder().encode(bearer)
    ));
    let mismatch = 0;
    for (let i = 0; i < digest.length; i++) mismatch |= digest[i] ^ Number.parseInt(tokenHash.slice(i * 2, i * 2 + 2), 16);
    if (mismatch) return reply({ error: "Acesso negado." }, 401);
    const params = new URL(incoming.url).searchParams;
    const after = params.get("after") ?? "";
    if (after.length > 160 || (after && !/^[A-Za-z0-9_.:|-]+$/.test(after))) {
      return reply({ error: "Cursor inválido." }, 400);
    }
    const target = new URL("/rest/v1/wms_stock_positions", url);
    const scope = { warehouse_code: "eq.VDCG", source_type: "eq.CAPTACAO" };
    const query = { ...scope, select: columns, active: "eq.true", archived: "eq.false",
      order: "codigo_material.asc,id.asc", limit: "301" };
    const read = (url) => request(url, {
      method: "GET", signal: globalThis.AbortSignal.timeout(8000), redirect: "error",
      headers: { apikey: key, Authorization: "Bearer " + key }
    });
    try {
      if (params.get("manifest") === "1") {
        const result = await read(new URL("/rest/v1/rpc/wms_edge_vdcg_read_manifest", url));
        if (!result.ok) return reply({ error: "Manifesto indisponível." }, 503);
        const [manifest] = await result.json();
        if (!Number.isSafeInteger(manifest?.positions) || manifest.positions < 0 ||
            !/^[a-f0-9]{64}$/.test(manifest.content_hash ?? "")) {
          return reply({ error: "Manifesto inválido." }, 502);
        }
        return reply({ warehouse: "VDCG", source: "CAPTACAO", ...manifest });
      }
      if (after) {
        target.search = new URLSearchParams({ ...scope, select: "codigo_material",
          id: "eq." + after, limit: "1" }).toString();
        const cursor = await read(target);
        if (!cursor.ok) return reply({ error: "Cursor temporariamente indisponível." }, 503);
        const sku = (await cursor.json())[0]?.codigo_material;
        if (typeof sku !== "string" || !sku || /["\\(),\u0000-\u001f]/.test(sku)) {
          return reply({ error: "Cursor não encontrado no estoque autorizado." }, 409);
        }
        query.codigo_material = "gte." + sku;
        query.or = '(codigo_material.gt."' + sku + '",and(codigo_material.eq."' + sku +
          '",id.gt."' + after + '"))';
      }
      target.search = new URLSearchParams(query).toString();
      const result = await read(target);
      if (!result.ok) return reply({ error: "Fonte indisponível." }, 503);
      const rows = await result.json();
      if (!Array.isArray(rows) || rows.length > 301 || new Set(rows.map((row) => row?.id)).size !== rows.length ||
          rows.some((row) => row?.warehouse_code !== "VDCG" || row.source_type !== "CAPTACAO" ||
            row.active !== true || !/^[A-Za-z0-9_.:|-]{1,160}$/.test(row.id ?? ""))) {
        return reply({ error: "Página fora do escopo." }, 502);
      }
      const page = rows.slice(0, 300);
      return reply({ warehouse: "VDCG", source: "CAPTACAO", after, rows: page,
        next: rows.length > page.length ? page.at(-1).id : null });
    } catch {
      return reply({ error: "Fonte indisponível." }, 503);
    }
  };
}
