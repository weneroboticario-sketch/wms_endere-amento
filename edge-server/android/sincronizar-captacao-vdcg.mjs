import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { refreshCaptureReplica } from "../sync/refresh-capture-vdcg.mjs";

const root = join(homedir(), ".local", "share", "wms-edge");
const data = join(root, "captacao-vdcg-bootstrap");
const statusPath = join(data, "sync-status.json");
const initialPath = join(data, "stock.sqlite");
const pilot = (await readFile(join(root, "data", "internet-vdcg.token"), "utf8")).trim();
if (!/^[a-f0-9]{64}$/.test(pilot)) throw new Error("Credencial local inválida.");
const token = createHmac("sha256", Buffer.from(pilot, "hex"))
  .update("wms-enderecamento/vdcg/v1/bootstrap").digest("hex");
const once = process.argv.includes("--once");
const stagingPath = (hash) => join(data, "stock-" + hash + ".sqlite");
let path = initialPath;
try {
  const previous = JSON.parse(await readFile(statusPath, "utf8"));
  if (/^stock-[a-f0-9]{64}\.sqlite$/.test(previous.file ?? "")) path = join(data, previous.file);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

async function publish(status) {
  const file = path.slice(data.length + 1);
  const temporary = join(data, ".sync-status.json.tmp");
  await writeFile(temporary, JSON.stringify({ ...status, file }) + "\n", { mode: 0o600 });
  await rename(temporary, statusPath);
  console.log(JSON.stringify(status));
}

let failures = 0;
while (true) {
  try {
    const result = await refreshCaptureReplica({ path, stagingPath, token });
    path = result.path;
    failures = 0;
    await publish({ ok: true, positions: result.positions, confirmedAt: result.confirmedAt });
  } catch {
    failures++;
    await publish({ ok: false, reason: "Conferência indisponível; réplica anterior preservada." });
    if (once) process.exitCode = 1;
  }
  if (once) break;
  await wait(failures ? Math.min(600_000, 30_000 * 2 ** Math.min(failures - 1, 5)) : 120_000);
}
