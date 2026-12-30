import { openReplica } from "./replica.mjs";

export const warehouse = "VDCG";
const fields = ["id", "warehouse_code", "source_type", "codigo_material", "codigo_endereco",
  "total_fisico", "total_alocado", "total_disponivel", "updated_at"];

function scoped(row) {
  return row && typeof row.id === "string" && row.id.length > 0 &&
    row.warehouse_code === warehouse && row.source_type === "CAPTACAO" &&
    fields.every((field) => Object.hasOwn(row, field)) &&
    Object.keys(row).every((field) => fields.includes(field));
}

export function reconcileCapture(previous, current, cursor) {
  if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error("Checkpoint inválido.");
  const index = (rows) => {
    const result = new Map();
    for (const row of rows) {
      if (!scoped(row) || result.has(row.id)) throw new Error("Posição repetida ou fora da Captação VDCG.");
      result.set(row.id, Object.fromEntries(fields.map((field) => [field, row[field]])));
    }
    return result;
  };
  const before = index(previous);
  const after = index(current);
  const changes = [];
  for (const id of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const row = after.get(id);
    if (JSON.stringify(row) === JSON.stringify(before.get(id))) continue;
    changes.push({ warehouse, id, sequence: cursor + changes.length + 1,
      ...(row ? { operation: "upsert", row } : { operation: "delete" }) });
  }
  return changes;
}

export function applyCaptureDelta(path, { from, events }) {
  if (!Number.isSafeInteger(from) || from < 0 || !Array.isArray(events) ||
      events.some((event, index) => event?.warehouse !== warehouse || event.sequence !== from + index + 1 ||
        !["upsert", "delete"].includes(event.operation) ||
        (event.operation === "upsert" && !scoped(event.row)))) {
    throw new Error("Lote fora do escopo ou do checkpoint.");
  }
  const replica = openReplica(path, warehouse);
  try {
    const cursor = replica.cursor();
    if (cursor < from) throw new Error("Checkpoint local incompatível.");
    if (cursor >= from + events.length) return cursor;
    for (let index = 0; index < events.length; index += 500) replica.apply(events.slice(index, index + 500));
    return replica.cursor();
  } finally { replica.close(); }
}
