// Diagnóstico de schema somente-leitura, com concorrência limitada para evitar
// dezenas de verificações sequenciais sem sobrecarregar o Supabase.
export async function checkHealthColumns(requiredColumns, probe, { concurrency = 6 } = {}) {
  const work = Object.entries(requiredColumns || {}).flatMap(([table, columns]) =>
    (columns || []).map(column => ({ table, column }))
  );
  const checked = new Array(work.length);
  let next = 0;
  const limit = Math.min(work.length, Math.max(1, Math.floor(Number(concurrency)) || 1));

  async function worker() {
    while (next < work.length) {
      const index = next++;
      const { table, column } = work[index];
      let probeResult;
      try {
        probeResult = await probe(table, column);
      } catch (error) {
        probeResult = { ok: null, error: String(error?.message || error) };
      }
      checked[index] = {
        table,
        column,
        ok: probeResult?.ok ?? null,
        error: String(probeResult?.error || "")
      };
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));
  return {
    checked,
    missing: checked.filter(item => item.ok === false),
    errors: checked.filter(item => item.ok === null && item.error)
  };
}
