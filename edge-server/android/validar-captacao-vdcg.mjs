import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const expectedCount = Number(process.argv[2]);
const expectedHash = process.argv[3] ?? "";
if (!Number.isSafeInteger(expectedCount) || expectedCount < 1 || !/^[a-f0-9]{64}$/.test(expectedHash)) {
  throw new Error("Manifesto de validação inválido.");
}
const path = join(homedir(), ".local", "share", "wms-edge", "captacao-vdcg-bootstrap", "stock.sqlite");
const db = new DatabaseSync(path, { readOnly: true });
try {
  const integrity = db.prepare("PRAGMA integrity_check").get().integrity_check === "ok";
  const complete = db.prepare("SELECT complete FROM bootstrap_cursor WHERE id = 1").get()?.complete === 1;
  const hash = createHash("sha256");
  let count = 0;
  let outsideScope = 0;
  for (const entry of db.prepare("SELECT warehouse, id, body FROM stock ORDER BY id COLLATE BINARY").iterate()) {
    const row = JSON.parse(entry.body);
    if (entry.warehouse !== "VDCG" || row.warehouse_code !== "VDCG" ||
        row.source_type !== "CAPTACAO" || row.active !== true || row.id !== entry.id) outsideScope++;
    if (count) hash.update("\n");
    hash.update([entry.id, row.codigo_material, row.codigo_endereco ?? "", row.total_fisico ?? "",
      row.total_alocado ?? "", row.total_disponivel ?? ""].join("\x1f"), "utf8");
    count++;
  }
  const matchesOrigin = count === expectedCount && hash.digest("hex") === expectedHash;
  const ok = integrity && complete && matchesOrigin && outsideScope === 0;
  console.log(JSON.stringify({ ok, integrity, complete, positions: count, matchesOrigin, outsideScope }));
  if (!ok) process.exitCode = 1;
} finally {
  db.close();
}
