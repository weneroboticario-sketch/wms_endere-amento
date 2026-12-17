import { escapeHtml } from "./utils.js";

const noticeTypes = [
  [/Não atualizado na carga parcial/, "Não atualizado"],
  [/Ausente na carga completa/, "Ausente na carga"],
  [/algumas posições não confirmadas/, "Posições não confirmadas"],
  [/não confirmad/i, "Carga não confirmada"],
  [/presente na última carga/, ""]
];

export function stockImportNoticesHtml(message, { exceptionsOnly = false } = {}) {
  return String(message || "").split(" | ").filter(Boolean).map(text => {
    const [source] = text.split(" · ");
    const type = noticeTypes.find(([pattern]) => pattern.test(text));
    const status = type ? type[1] : "Não confirmada";
    if (!status && exceptionsOnly) return "";
    const date = text.match(/\d{2}\/\d{2}\/\d{4}(?:,?\s+\d{2}:\d{2})(?::\d{2})?/)?.[0] || "sem data";
    const showDate = !exceptionsOnly || status === "Não atualizado" || status === "Ausente na carga";
    return stockImportChip(source, [status, showDate ? date : ""].filter(Boolean).join(" · "), Boolean(status), text);
  }).join("");
}

export function stockImportSummaryHtml(batches, warehouse, formatDate) {
  return ["LOJA", "CAPTACAO"].map(source => {
    const batch = batches.find(item => item.warehouse_code === warehouse && item.source_type === source);
    const date = batch && (batch.finished_at || batch.created_at);
    return stockImportChip(source === "LOJA" ? "Loja" : "Captação", date ? formatDate(date) : "Sem data", !date);
  }).join("");
}

function stockImportChip(source, value, warning, detail) {
  const title = detail ? ` title="${escapeHtml(detail)}"` : "";
  return `<span class="stock-import-chip${warning ? " stock-import-chip--warning" : ""}"${title}><strong>${escapeHtml(source)}</strong> ${escapeHtml(value)}</span>`;
}
