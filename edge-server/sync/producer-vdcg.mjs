import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { createHash, sign } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { reconcileCapture } from "./captacao-vdcg.mjs";

const run = promisify(execFile);
const [root, psql, age, certificate] = process.argv.slice(2);
if (![root, psql, age, certificate].every(Boolean)) throw new Error("Configuração local ausente.");
const outbox = join(root, "producer");
await mkdir(outbox, { recursive: true, mode: 0o700 });
const existing = (await readdir(outbox)).filter((name) => /^batch-\d{12}$/.test(name)).sort();
const previous = existing.length
  ? JSON.parse(await readFile(join(outbox, existing.at(-1), "checkpoint.json"), "utf8"))
  : { cursor: 26, tracked: [], hashes: {} };

const tracked = Buffer.from(JSON.stringify(previous.tracked)).toString("hex");
const filter = previous.tracked.length
  ? "and id in (select jsonb_array_elements_text(convert_from(decode('" + tracked + "','hex'),'UTF8')::jsonb))"
  : "";
const sql = `
begin read only;
set local statement_timeout='8s';
select coalesce(json_agg(q order by id),'[]'::json) from (
  select id,warehouse_code,source_type,codigo_material,codigo_endereco,
    total_fisico::text,total_alocado::text,total_disponivel::text,updated_at
  from public.wms_stock_positions
  where warehouse_code='VDCG' and source_type='CAPTACAO' and active is true ${filter}
  limit 25
) q;
commit;`;
const connection = [
  "host=aws-1-us-west-2.pooler.supabase.com", "port=5432", "dbname=postgres",
  "user=postgres.bzqulgdtfpcmkyaldssy", "sslmode=verify-full", "connect_timeout=10",
  "sslrootcert='" + certificate.replace(/\\/g, "/").replace(/'/g, "\\'") + "'"
].join(" ");
const { stdout } = await run(psql, ["-X", "-q", "-A", "-t", "-w", "-d", connection,
  "-v", "ON_ERROR_STOP=1", "-c", sql], { timeout: 25_000, maxBuffer: 262144 });
const rows = JSON.parse(stdout.trim());
if (!Array.isArray(rows) || rows.length > 25 || (!previous.tracked.length && rows.length === 0)) {
  throw new Error("Amostra inesperada.");
}
const normalized = reconcileCapture([], rows, 0);
const hashes = Object.fromEntries(normalized.map(({ id, row }) =>
  [id, createHash("sha256").update(JSON.stringify(row)).digest("hex")]));
const ids = previous.tracked.length ? previous.tracked : Object.keys(hashes);
if (Object.keys(hashes).some((id) => !ids.includes(id))) throw new Error("ID fora do piloto.");
const events = normalized.filter(({ id }) => hashes[id] !== previous.hashes[id]);
for (const id of Object.keys(previous.hashes)) {
  if (!Object.hasOwn(hashes, id)) events.push({ warehouse: "VDCG", id, operation: "delete" });
}
if (!events.length) {
  console.log(JSON.stringify({ events: 0, checkpoint: previous.cursor, tracked: ids.length }));
} else {
  events.forEach((event, index) => { event.sequence = previous.cursor + index + 1; });
  const label = String(previous.cursor).padStart(12, "0");
  const name = "wms-vdcg-" + label + ".json.age";
  const staging = await mkdtemp(join(outbox, ".staging-"));
  const packet = join(staging, name);
  const payload = JSON.stringify({ project: "bzqulgdtfpcmkyaldssy", warehouse: "VDCG",
    source: "CAPTACAO", from: previous.cursor, events });
  const child = run(age, ["-R", join(root, "wms-edge-recebimento-publica.txt"), "-o", packet], { timeout: 15000 });
  child.child.stdin.on("error", () => {});
  child.child.stdin.end(payload);
  await child;
  const signingKey = await readFile(join(root, "signed-inbox/signer-private.pem"), "utf8");
  await writeFile(packet + ".sig", sign(null, await readFile(packet), signingKey), { flag: "wx", mode: 0o600 });
  const cursor = previous.cursor + events.length;
  await writeFile(join(staging, "checkpoint.json"), JSON.stringify({ cursor, tracked: ids, hashes }),
    { flag: "wx", mode: 0o600 });
  await rename(staging, join(outbox, "batch-" + label));
  console.log(JSON.stringify({ events: events.length, checkpoint: cursor, tracked: ids.length }));
}
