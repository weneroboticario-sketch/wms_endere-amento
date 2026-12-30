import { readFile } from "node:fs/promises";
import { join } from "node:path";

async function probe() {
  const data = process.env.WMS_EDGE_DATA;
  if (!data) throw new Error("Diretório local obrigatório.");
  const { port = 8686 } = JSON.parse(await readFile(join(data, "config.json"), "utf8"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Porta inválida.");
  const token = (await readFile(join(data, "api.token"), "utf8")).trim();
  const response = await fetch("http://127.0.0.1:" + port + "/health", {
    headers: { Authorization: "Bearer " + token }, redirect: "error", signal: globalThis.AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error("Healthcheck indisponível.");
  const { status, sync, backup, cursor } = await response.json();
  const ok = status === "ok" && sync !== "degraded" && backup !== "degraded";
  console.log(JSON.stringify({ component: "wms_edge_local", ok, sync, backup, cursor }));
  if (!ok) process.exitCode = 1;
}

probe().catch(() => {
  console.log(JSON.stringify({ component: "wms_edge_local", ok: false }));
  process.exitCode = 1;
});
