import { createHmac, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(homedir(), ".local", "share", "wms-edge");
const data = join(root, "data-vdcg-operacional");
const pilotKey = (await readFile(join(root, "data", "internet-vdcg.token"), "utf8")).trim();
if (!/^[a-f0-9]{64}$/.test(pilotKey)) throw new Error("Credencial do piloto inválida.");
const derive = (purpose) => createHmac("sha256", Buffer.from(pilotKey, "hex"))
  .update("wms-enderecamento/vdcg/v1/" + purpose).digest("hex");

const current = JSON.parse(await readFile(join(root, "data", "config.json"), "utf8"));
await mkdir(data, { mode: 0o700 });
const save = (name, value) => writeFile(join(data, name), value + "\n", { flag: "wx", mode: 0o600 });
await save("api.token", randomBytes(32).toString("hex"));
await save("pull.token", derive("feed"));
await save("tunnel.token", derive("tunnel"));
await save("config.json", JSON.stringify({
  warehouse: "VDCG", port: 18747, intervalMs: 120_000,
  pull: {
    enabled: false, source: "CAPTACAO",
    url: "https://bzqulgdtfpcmkyaldssy.supabase.co/functions/v1/wms-edge-vdcg-feed"
  },
  tunnel: { enabled: false },
  backup: current.backup?.enabled && current.backup.recipient
    ? { enabled: true, recipient: current.backup.recipient } : { enabled: false }
}));
console.log("Diretório operacional preparado. A sincronização e o túnel aguardam a validação da fonte.");
