import { escapeHtml } from "./utils.js";

export function groupReplenishmentRoute(route, skuKey = String) {
  const streets = new Map();
  for (const entry of route) {
    const street = entry.address?.rua || "";
    const key = JSON.stringify([entry.priority, street]);
    if (!streets.has(key)) streets.set(key, { street, priority: entry.priority, groups: new Map() });
    const { groups } = streets.get(key);
    const sku = skuKey(entry.item.codigoMaterial || "");
    const groupKey = JSON.stringify([entry.address?.code || "", sku || entry.item.id]);
    if (!groups.has(groupKey)) groups.set(groupKey, { sku, entries: [] });
    groups.get(groupKey).entries.push(entry);
  }
  return [...streets.values()].map(({ street, priority, groups }) => ({
    street, priority, groups: [...groups.values()]
  }));
}

export function replenishmentOperationalTable(route, { skuKey, rowHtml, streetAction }) {
  const headers = ["Seleção", "SKU", "Descrição", "Localização", "Solicitada", "Atendida", "Pendente", "Responsável", "Status", "Ações"];
  const sections = groupReplenishmentRoute(route, skuKey).map(section => {
    const street = section.street ? "Rua " + section.street : "Sem localização definida";
    const prefix = section.priority === 0 ? "Cliente urgente · " : "";
    const groups = section.groups.map(group => [
      group.entries.length > 1 ? `<tr class="replenishment-sku-heading"><th colspan="10" scope="rowgroup">SKU ${escapeHtml(group.sku)} · ${group.entries.length} pedidos</th></tr>` : "",
      ...group.entries.map(rowHtml)
    ].join("")).join("");
    return `<tbody><tr class="replenishment-street-heading"><th colspan="10">${escapeHtml(prefix + street)}${streetAction(section.street)}</th></tr>${groups}</tbody>`;
  });
  return `<div class="replenishment-table-scroll" role="region" aria-label="Fila de reposição" tabindex="0"><table class="replenishment-operational-table"><thead><tr>${headers.map(header => `<th scope="col">${header}</th>`).join("")}</tr></thead>${sections.join("")}</table></div>`;
}

export function canAssignReplenishmentInBatch(row, actor, warehouse, future = false) {
  return Boolean(row?.id && row.updatedAt && actor?.id && warehouse &&
    ["ADMINISTRADOR", "SUPERVISOR"].includes(actor.role) && row.warehouseCode === warehouse &&
    row.status === "PENDENTE" && !row.responsavelId && Number(row.attendedQty) === 0 &&
    !row.isDeleted && !row.cancellationRequestedAt && !future);
}
