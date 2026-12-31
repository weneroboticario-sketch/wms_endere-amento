import { Buffer } from "node:buffer";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const destination = process.argv[2];
if (!destination) throw new Error("Informe o caminho do instalador de saída.");
const files = [
  "server.mjs", "sealed-query.mjs", "guardian-local.mjs", "sync/replica.mjs", "sync/pull.mjs",
  "backup/replica.mjs", "android/diagnostico.sh", "android/supervisor.sh"
];
const root = new URL("../", import.meta.url);
const template = await readFile(new URL("android/instalar-modelo.sh", root), "utf8");
const commands = ['mkdir -p -- "$staging/sync" "$staging/backup"'];
for (const name of files) {
  const path = name.replace(/^android\//, "");
  const raw = await readFile(new URL(name, root), "utf8");
  const normalized = Buffer.from(raw.replace(/\r\n/g, "\n"));
  const payload = normalized.toString("base64").match(/.{1,76}/g).join("\n");
  commands.push('base64 -d > "$staging/' + path + '" <<\'WMS_FILE\'\n' + payload + "\nWMS_FILE");
}
const installer = template.replace(/\r\n/g, "\n").replace("# COMPONENTES EMBUTIDOS", commands.join("\n"));
await mkdir(dirname(resolve(destination)), { recursive: true });
await writeFile(destination, installer, { flag: "wx", mode: 0o700 });
