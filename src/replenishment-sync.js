import { isReplenishmentVisibleInActiveQueue } from "./replenishment.js";

export function chooseReplenishmentRevision(previous, incoming) {
  if (!previous) return incoming;
  if (!incoming) return previous;
  if (!isReplenishmentVisibleInActiveQueue(previous) && isReplenishmentVisibleInActiveQueue(incoming)) {
    return previous;
  }
  if (isReplenishmentVisibleInActiveQueue(previous) && !isReplenishmentVisibleInActiveQueue(incoming)) {
    return incoming;
  }
  const version = row => Date.parse(row.updated_at || row.updatedAt || row.created_at || row.createdAt || "");
  const oldVersion = version(previous);
  const newVersion = version(incoming);
  return Number.isFinite(oldVersion) && (!Number.isFinite(newVersion) || newVersion < oldVersion)
    ? previous : incoming;
}

export function reconcileReplenishmentSnapshot(previous, snapshots, changes) {
  const known = new Map(previous.map(row => [row.id, row]));
  const result = new Map();
  for (const rows of snapshots) {
    for (const row of rows) {
      result.set(row.id, chooseReplenishmentRevision(result.get(row.id) || known.get(row.id), row));
    }
  }
  for (const [id, row] of changes) {
    if (row) result.set(id, chooseReplenishmentRevision(result.get(id) || known.get(id), row));
    else result.delete(id);
  }
  return [...result.values()];
}

export function advanceReplenishmentCursor(cursor, rows, now = Date.now()) {
  return rows.reduce((latest, row) => {
    const timestamp = Date.parse(row.updated_at || "");
    return Number.isFinite(timestamp) && timestamp <= now ? Math.max(latest, timestamp) : latest;
  }, cursor);
}
