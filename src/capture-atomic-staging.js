// WMS VDCG: only the final server transaction may report committed rows.
export function validateCaptureRows(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 100000) throw new Error("Manifesto CAPTAÇÃO inválido.");
  const keys = new Set();
  for (const row of rows) {
    if (!row || typeof row.codigo_material !== "string" || !row.codigo_material.trim() ||
        typeof row.codigo_endereco !== "string" || (!row.codigo_endereco && row.sem_localizacao !== true) ||
        !["total_fisico","total_alocado","total_disponivel"].every(k => typeof row[k] === "number" && Number.isFinite(row[k]))) {
      throw new Error("Linha inválida: nenhuma posição enviada.");
    }
    const key = JSON.stringify([row.codigo_material,row.codigo_endereco]);
    if (keys.has(key)) throw new Error("Posição duplicada no manifesto.");
    keys.add(key);
  }
}
export async function captureDigest(rows, cryptoApi = globalThis.crypto) {
  validateCaptureRows(rows);
  const hash = await cryptoApi.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(rows)));
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,"0")).join("");
}
const transient = error => ["57014","PGRST000","PGRST001","PGRST002","408","429","502","503","504"].includes(String(error?.code || error?.status)) ||
  /timeout|timed out|network|fetch|connection|gateway/i.test(String(error?.message));
const normalizeError = error => Object.assign(new Error(error?.message || "Servidor não confirmou a operação."), {code:error?.code});
export async function stageCaptureSnapshot({rpc,batchId,rows,digest,onProgress=()=>{},chunkSize=200,retries=3,wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))}) {
  validateCaptureRows(rows);
  if (!batchId || !/^[a-f0-9]{64}$/.test(digest) || !Number.isInteger(chunkSize) || chunkSize<1 || chunkSize>500) throw new Error("Manifesto CAPTAÇÃO inválido.");
  let confirmed=0;
  for(let start=0;start<rows.length;start+=chunkSize) {
    const chunk=rows.slice(start,start+chunkSize);
    let error;
    for(let i=0;i<=retries;i++) {
      try {
        const res=await rpc("wms_capture_stage_chunk_v4",{p_batch_id:batchId,p_digest:digest,p_start:start,p_total:rows.length,p_rows_text:JSON.stringify(chunk)});
        if(res?.error) throw res.error;
        if(res?.data!==chunk.length) throw new Error("Confirmação de staging incompleta.");
        error=null; break;
      } catch(e) {
        error=e;
        if(i===retries || !transient(e)) throw normalizeError(e);
        await wait(Math.min(4000,250*2**i));
      }
    }
    if(error) throw normalizeError(error);
    confirmed+=chunk.length;
    onProgress({staged:confirmed,total:rows.length,committed:0});
  }
  return {batchId,digest,staged:confirmed,committed:0};
}
// An HTTP response may be lost after DB commit. Verify status, never guess success.
export async function finalizeCaptureSnapshot({rpc,args,readStatus}) {
  try {
    const response=await rpc("wms_capture_finalize_v4",args);
    if(response?.error) throw response.error;
    if(response?.data?.status!=="COMPLETED") throw new Error("Finalização não confirmada.");
    return response.data;
  } catch(error) {
    const actual=await readStatus().catch(()=>null);
    if(actual?.status==="COMPLETED" && actual.id===args.p_batch_id && actual.request_id==="capture-v4:"+args.p_digest) {
      return {...actual,recovered:true};
    }
    throw normalizeError(error);
  }
}
