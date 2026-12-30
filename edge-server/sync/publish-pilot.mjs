import { execFile } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFile, mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { reconcileCapture } from "./captacao-vdcg.mjs";

const run = promisify(execFile);
const [directory, recipient, executable] = process.argv.slice(2);
if (!directory || !recipient || !executable) throw new Error("Parâmetros de publicação ausentes.");
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const rows = JSON.parse(chunks.join(""));
if (!Array.isArray(rows) || rows.length !== 25) throw new Error("O piloto exige exatamente 25 posições.");
await mkdir(directory, { recursive: true, mode: 0o700 });
const privatePath = join(directory, "signer-private.pem");
const publicPath = join(directory, "wms-vdcg-signer.pem");
let privateKey;
try { privateKey = await readFile(privatePath, "utf8"); } catch (error) {
  if (error.code !== "ENOENT") throw error;
  const keys = generateKeyPairSync("ed25519");
  privateKey = keys.privateKey.export({ format: "pem", type: "pkcs8" });
  await writeFile(privatePath, privateKey, { flag: "wx", mode: 0o600 });
  await writeFile(publicPath, keys.publicKey.export({ format: "pem", type: "spki" }), { flag: "wx", mode: 0o644 });
}
const events = reconcileCapture([], rows, 0);
const payload = JSON.stringify({ project: "bzqulgdtfpcmkyaldssy", warehouse: "VDCG", source: "CAPTACAO", from: 0, events });
const file = join(directory, "wms-vdcg-000000000000.json.age");
const child = run(executable, ["-R", recipient, "-o", file + ".partial"], { timeout: 15_000 });
child.child.stdin.on("error", () => {});
child.child.stdin.end(payload);
await child;
await writeFile(file + ".sig", sign(null, await readFile(file + ".partial"), privateKey), { flag: "wx", mode: 0o600 });
await rename(file + ".partial", file);
console.log(JSON.stringify({ package: "wms-vdcg-000000000000.json.age", events: events.length }));
