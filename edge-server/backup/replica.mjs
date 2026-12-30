import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, rename, rm, stat, statfs, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { promisify } from "node:util";

const run = promisify(execFile);

export async function backupReplica({ database, directory, recipient }) {
  if (typeof recipient !== "string" || !/^age1[a-z0-9]{40,100}$/.test(recipient)) throw new Error("Destinatário age inválido.");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const space = await statfs(directory);
  if (space.bavail * space.bsize < (await stat(database)).size * 3 + 16_777_216) throw new Error("Espaço insuficiente.");
  const work = await mkdtemp(join(directory, ".partial-"));
  try {
    const plaintext = join(work, "stock.sqlite");
    const encrypted = join(work, "stock.sqlite.age");
    const db = new DatabaseSync(database, { readOnly: true });
    try { await backup(db, plaintext); } finally { db.close(); }
    await run("age", ["--recipient", recipient, "--output", encrypted, plaintext], { timeout: 120_000 });
    await rm(plaintext);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(encrypted)) hash.update(chunk);
    await writeFile(join(work, "checksum.sha256"), hash.digest("hex") + "  stock.sqlite.age\n", { mode: 0o600 });
    const destination = join(directory, "replica-" + new Date().toISOString().replace(/[:.]/g, "-"));
    await rename(work, destination);
    return destination;
  } catch (error) {
    for (const name of ["stock.sqlite", "stock.sqlite.age", "checksum.sha256"]) await rm(join(work, name), { force: true });
    await rm(work, { recursive: false, force: true }).catch(() => {});
    throw error;
  }
}
