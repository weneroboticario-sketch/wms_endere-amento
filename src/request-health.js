const samples = [];
export function isServiceRestricted(error) {
  const text = String(error?.message || error || '').toLowerCase();
  return Number(error?.status) === 402 || /exceed_egress_quota|service for this project is restricted|overdue_payment/.test(text);
}
export function serviceFailureMessage(error) {
  if (isServiceRestricted(error)) return 'Serviço temporariamente bloqueado pelo provedor. O administrador deve verificar a cota e o faturamento do Supabase. Não é necessário trocar a senha.';
  if (Number(error?.status) === 429) return 'Muitas tentativas. Aguarde antes de tentar novamente.';
  if (Number(error?.status) >= 500 || /failed to fetch|network|fetch failed|timeout|timed out/i.test(String(error?.message || error || ''))) return 'Não foi possível conectar ao serviço agora. Verifique a conexão e tente novamente em instantes.';
  return '';
}
export function isCancelledRequest(error) {
  const code = String(error?.code || error?.sql_state || '');
  const message = String(error?.message || error?.details || error?.hint || '');
  return error?.name === 'AbortError' ||
    code === '57014' ||
    /aborterror|operation was aborted|signal is aborted|statement timeout|canceling statement due to statement timeout/i.test(message);
}
// Supabase RPCs may return an object, whereas HEAD counts carry only "count".
export function responseRequestMetrics(endpoint, response) {
  const data = response?.data;
  const rows = Array.isArray(data) ? data.length
    : endpoint === "fetch-product-catalog" && data && typeof data === "object"
      ? Object.keys(data).length : null;
  const count = Number.isFinite(Number(response?.count)) && response?.count != null
    ? Number(response.count) : null;
  return { rows, count };
}
function latencyPercentile(sorted, fraction) {
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}
export function summarizeRequestHealth(events = samples) {
  const requests = Array.isArray(events) ? events : [];
  const latencies = requests.map(entry => Number(entry.latencyMs))
    .filter(value => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  const slowest = requests
    .filter(entry => Number.isFinite(Number(entry.latencyMs)) && Number(entry.latencyMs) >= 0)
    .reduce((worst, entry) =>
      !worst || Number(entry.latencyMs) > Number(worst.latencyMs) ? entry : worst, null);
  return {
    total: requests.length,
    success: requests.filter(entry => entry.status >= 200 && entry.status < 300).length,
    failed: requests.filter(entry => entry.status < 200 || entry.status >= 300).length,
    partial: requests.filter(entry => entry.status === 206).length,
    p50Ms: latencyPercentile(latencies, 0.50),
    p95Ms: latencyPercentile(latencies, 0.95),
    slow: latencies.filter(ms => ms >= 2000).length,
    slowestEndpoint: slowest ? String(slowest.endpoint || "") : ""
  };
}
export function recordRequestHealth(endpoint, started, { status = 0, rows = null, count = null, attempt = 0 } = {}) {
  // Labels and aggregate counts only: no URLs, query parameters, bodies, credentials or product data.
  samples.push({
    endpoint: String(endpoint).replace(/[^a-z0-9_-]/gi, "").slice(0, 80),
    latencyMs: Math.max(0, Math.round(performance.now() - started)),
    status: Number(status) || 0,
    rows: rows == null ? null : Number(rows) || 0,
    count: count == null ? null : Number(count) || 0,
    attempt, category: Number(status) === 504 ? "gateway-timeout" : Number(status) >= 500 ? "server-error" : Number(status) === 429 ? "rate-limit" : Number(status) === 0 ? "network-error" : "response", at: new Date().toISOString()
  });
  if (samples.length > 100) samples.shift();
}
export function requestHealthSnapshot() { return samples.map(sample => ({ ...sample })); }
