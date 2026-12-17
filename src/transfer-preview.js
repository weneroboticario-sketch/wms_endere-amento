import { stockImportNoticesHtml } from "./stock-import-notice.js";
import { escapeHtml } from "./utils.js";

export function transferPreviewRowsHtml(items, { formatQty, originLabel, locationLabel }) {
  if (!items.length) return '<tr><td colspan="10">Nenhuma prévia carregada.</td></tr>';
  const quantity = value => value == null || value === "" ? "—" : escapeHtml(formatQty(value));
  const numeric = value => `<td class="transfer-preview-number">${quantity(value)}</td>`;
  const text = (value, className) => `<td class="${className}"><span title="${escapeHtml(value)}">${escapeHtml(value)}</span></td>`;

  return items.map(item => {
    const location = locationLabel(item);
    const errors = [...new Set(item.errors || [])];
    const alerts = [
      item.stockBaseFound === false ? "SKU fora da base" : "",
      Number(item.captureAvailable) < 0 ? "Saldo negativo" : "",
      Number(item.quantityShortage) > 0 ? `Faltam ${formatQty(item.quantityShortage)}` : "",
      Number(item.suggestedCaptureQty) > 0 && !item.suggestedLocation && !item.captureLocationSnapshot ? "Sem localização" : ""
    ].filter(Boolean);
    const notices = stockImportNoticesHtml(item.previewStockFreshness, { exceptionsOnly: true });
    const status = errors.length
      ? `<details class="transfer-preview-errors"><summary>${errors.length === 1 ? "1 erro" : `${errors.length} erros`}</summary><ul>${errors.map(error => `<li>${escapeHtml(error)}</li>`).join("")}</ul></details>`
      : escapeHtml(alerts.join(" · ") || (notices ? "" : "OK"));
    return [
      "<tr>",
      text(item.sku, "transfer-preview-sku"),
      text(item.description, "transfer-preview-description"),
      `<td class="transfer-preview-number">${quantity(item.requestedQty)} <span class="transfer-preview-unit">${escapeHtml(item.unit || "UN")}</span></td>`,
      numeric(item.storeAvailable), numeric(item.captureAvailable),
      numeric(item.suggestedStoreQty), numeric(item.suggestedCaptureQty),
      text(originLabel(item.originSuggested), "transfer-preview-origin"),
      text(location, "transfer-preview-location"),
      `<td class="transfer-preview-status">${status}${notices ? `<div class="stock-import-notices">${notices}</div>` : ""}</td>`,
      "</tr>"
    ].join("");
  }).join("");
}
