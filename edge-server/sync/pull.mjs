import { Buffer } from "node:buffer";
export async function pullChanges(
  replica, { url, warehouse, token, source, onCaughtUp }, request = fetch
) {
  const endpoint = new URL(url);
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || typeof token !== "string" || !token) {
    throw new Error("Origem de sincronização inválida.");
  }
  if (source !== undefined && (warehouse !== "VDCG" || source !== "CAPTACAO")) {
    throw new Error("Escopo de sincronização inválido.");
  }
  for (let page = 0; page < 10; page++) {
    const cursor = replica.cursor();
    endpoint.searchParams.set("warehouse", warehouse);
    endpoint.searchParams.set("after", String(cursor));
    endpoint.searchParams.set("limit", "500");
    const response = await request(endpoint, {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
      redirect: "error", signal: globalThis.AbortSignal.timeout(15_000)
    });
    if (!response.ok || !response.body) throw new Error("Origem indisponível.");
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 2_097_152) throw new Error("Página excedeu o limite.");
      chunks.push(chunk);
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (body?.warehouse !== warehouse || body.after !== cursor || typeof body.more !== "boolean" ||
        !Array.isArray(body.events) || (body.more && body.events.length === 0)) throw new Error("Página incompatível.");
    if (body.events.length > 500 || body.events.some((event) => !event || event.sequence <= cursor)) {
      throw new Error("Página fora do cursor ou do limite.");
    }
    if (source && (body.source !== source || body.events.some((event) =>
      event.operation === "upsert" && event.row?.source_type !== source))) {
      throw new Error("Página fora da Captação VDCG.");
    }
    replica.apply(body.events);
    if (!body.more) {
      onCaughtUp?.();
      return replica.cursor();
    }
  }
  return replica.cursor();
}
