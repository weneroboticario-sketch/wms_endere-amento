import { DatabaseSync } from "node:sqlite";

export function openReplica(path, warehouse) {
  if (!warehouse || typeof warehouse !== "string") throw new Error("Depósito obrigatório.");
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS checkpoint (
      warehouse TEXT PRIMARY KEY, sequence INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS stock (
      warehouse TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
      PRIMARY KEY (warehouse, id)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS stock_capture_sku ON stock (
      warehouse, json_extract(body, '$.codigo_material'), id
    ) WHERE json_extract(body, '$.source_type') = 'CAPTACAO';
    CREATE INDEX IF NOT EXISTS stock_capture_location ON stock (
      warehouse, json_extract(body, '$.codigo_endereco'), id
    ) WHERE json_extract(body, '$.source_type') = 'CAPTACAO';
  `);
  const readCursor = db.prepare("SELECT sequence FROM checkpoint WHERE warehouse = ?");
  const writeCursor = db.prepare(`
    INSERT INTO checkpoint VALUES (?, ?)
    ON CONFLICT(warehouse) DO UPDATE SET sequence = excluded.sequence
  `);
  const upsert = db.prepare(`
    INSERT INTO stock VALUES (?, ?, ?)
    ON CONFLICT(warehouse, id) DO UPDATE SET body = excluded.body
  `);
  const remove = db.prepare("DELETE FROM stock WHERE warehouse = ? AND id = ?");
  const read = db.prepare("SELECT body FROM stock WHERE warehouse = ? AND id = ?");
  const captureLookup = (field) => db.prepare(`
    SELECT id, body FROM stock
    WHERE warehouse = 'VDCG' AND json_extract(body, '$.source_type') = 'CAPTACAO'
      AND json_extract(body, '$.${field}') = ? AND id > ?
    ORDER BY id LIMIT 101
  `);
  const lookup = { sku: captureLookup("codigo_material"), location: captureLookup("codigo_endereco") };
  const cursor = () => readCursor.get(warehouse)?.sequence ?? 0;

  return {
    cursor,
    get(id) {
      const row = read.get(warehouse, id);
      return row ? JSON.parse(row.body) : null;
    },
    findCapture(kind, value, after = "") {
      if (warehouse !== "VDCG") throw new Error("Réplica fora do escopo.");
      const matches = lookup[kind].all(value, after);
      const page = matches.slice(0, 100);
      return {
        rows: page.map(({ body }) => JSON.parse(body)),
        next: matches.length > page.length ? page.at(-1).id : null
      };
    },
    apply(events) {
      if (!Array.isArray(events) || events.length > 500) throw new Error("Lote de sincronização inválido.");
      db.exec("BEGIN IMMEDIATE");
      try {
        let last = cursor();
        let previous = 0;
        for (const event of events) {
          if (event?.warehouse !== warehouse || !Number.isSafeInteger(event.sequence) ||
              event.sequence <= previous || typeof event.id !== "string" || !event.id ||
              !["upsert", "delete"].includes(event.operation) ||
              (event.operation === "upsert" &&
                (event.row?.id !== event.id || event.row?.warehouse_code !== warehouse))) {
            throw new Error("Evento inválido, fora de ordem ou de outro depósito.");
          }
          previous = event.sequence;
          if (event.sequence <= last) continue;
          if (event.sequence !== last + 1) throw new Error("Lacuna no fluxo. Reconciliação necessária.");
          if (event.operation === "delete") remove.run(warehouse, event.id);
          else upsert.run(warehouse, event.id, JSON.stringify(event.row));
          last = event.sequence;
        }
        if (last) writeCursor.run(warehouse, last);
        db.exec("COMMIT");
        return last;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close()
  };
}
