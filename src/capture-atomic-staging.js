// WMS-only candidate. No production write path uses this module yet.
export async function stageCaptureSnapshot({rpc, batchId, rows, digest, onProgress = () => {}, chunkSize = 200, retries = 3}) {
  if (!batchId || !/^[a-f0-9]{64}$/i.test(digest) || !Array.isArray(rows) || !rows.length) throw new Error("Manifesto CAPTAÇÃO inválido.");
  if (!Number.isInteger(chunkSize) || chunkSize < 1 || chunkSize > 500) throw new Error("Tamanho do lote inválido.");
  const seen = new Set();
  for (const row of rows) {
    if (!row || !String(row.codigo_material || "").trim() || typeof row.codigo_endereco !== "string" ||
        !["total_fisico","total_alocado","total_disponivel"].every(key => typeof row[key] === "number" && Number.isFinite(row[key]))) throw new Error("Linha inválida: nenhuma posição enviada.");
    const key = JSON.stringify([row.codigo_material,row.codigo_endereco]);
    if (seen.has(key)) throw new Error("Posição duplicada no manifesto.");
    seen.add(key);
  }
  let confirmed = 0;
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start,start+chunkSize);
    let response;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try { response = await rpc("wms_capture_stage_chunk", {p_batch_id:batchId,p_digest:digest,p_start:start,p_total:rows.length,p_rows:chunk}); }
      catch (error) { response = {error}; }
      if (!response?.error && response?.data === chunk.length) break;
      const error = response?.error;
      if (attempt === retries || (error && !["57014","PGRST000","PGRST001","PGRST002"].includes(String(error.code)) && !/timeout|network|fetch|connection/i.test(String(error.message)))) throw Object.assign(new Error(error?.message || "Confirmação de staging incompleta."), {code:error?.code});
    }
    confirmed += chunk.length;
    onProgress({staged:confirmed,total:rows.length,committed:0});
  }
  return {batchId,digest,staged:confirmed,committed:0};
}
