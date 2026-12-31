import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { bootstrapCaptureVdcg } from "../sync/bootstrap-capture-vdcg.mjs";

const root = join(homedir(), ".local", "share", "wms-edge");
const pilot = (await readFile(join(root, "data", "internet-vdcg.token"), "utf8")).trim();
if (!/^[a-f0-9]{64}$/.test(pilot)) throw new Error("Credencial do piloto indisponível.");
const token = createHmac("sha256", Buffer.from(pilot, "hex"))
  .update("wms-enderecamento/vdcg/v1/bootstrap").digest("hex");
const folder = join(root, "captacao-vdcg-bootstrap");
await mkdir(folder, { mode: 0o700, recursive: true });
console.log("Iniciando ou retomando a carga da Captação VDCG.");
const count = await bootstrapCaptureVdcg(join(folder, "stock.sqlite"), token, fetch, {
  retry: true, onProgress: (positions) => console.log("Posições confirmadas no SQLite: " + positions)
});
console.log(JSON.stringify({ ok: true, scope: "CAPTACAO VDCG", positions: count }));
