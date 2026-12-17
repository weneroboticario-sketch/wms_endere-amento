const roles = new Set(["ADMINISTRADOR", "SUPERVISOR", "OPERADOR"]);

export function canCompleteReplenishmentInBatch(row, actor, warehouse, future = false) {
  const requested = Number(row?.requestedQty);
  return Boolean(row?.id && row.updatedAt && actor?.id && warehouse && roles.has(actor.role) &&
    row.warehouseCode === warehouse && row.responsavelId === actor.id && row.status === "SEPARADO" &&
    !row.isDeleted && !row.archived && !row.cancellationRequestedAt && !future &&
    Number.isFinite(requested) && requested > 0 && Number(row.attendedQty) === requested &&
    row.pendingQty != null && Number(row.pendingQty) === 0);
}

export function replenishmentBatchVersion(row) {
  return JSON.stringify([row.updatedAt, Number(row.requestedQty), Number(row.attendedQty)]);
}

export async function completeReplenishmentBatch(rows, { current, eligible, complete }) {
  const completed = [];
  const failed = [];
  const visited = new Set();
  const snapshot = rows.map(row => ({ id: row.id, sku: row.codigoMaterial, version: replenishmentBatchVersion(row) }));
  for (const row of snapshot) {
    if (visited.has(row.id)) continue;
    visited.add(row.id);
    try {
      const latest = current(row.id);
      if (!eligible(latest) || replenishmentBatchVersion(latest) !== row.version) {
        throw new Error("Pedido alterado. Confira novamente.");
      }
      await complete(row.id);
      completed.push(row.id);
    } catch (error) {
      failed.push({ id: row.id, sku: row.sku, error });
    }
  }
  return { completed, failed };
}
