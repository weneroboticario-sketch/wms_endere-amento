import { createEdgeServer } from "../server.mjs";
import { openReplica } from "../sync/replica.mjs";
import { readFileSync } from "node:fs";

// The test uses an independent SQLite database and a token distinct from production.
const token = readFileSync(0, "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Chave de teste inválida.");
const replica = openReplica(":memory:", "VDCG");
const id = "wms-synthetic-tunnel-vdcg";
replica.apply([{ sequence: 1, warehouse: "VDCG", id, operation: "upsert", row: {
  id, warehouse_code: "VDCG", source_type: "CAPTACAO", codigo_material: "999999999991",
  codigo_endereco: "R00-RK00-L00-A", active: true, total_fisico: 7,
  total_alocado: 0, total_disponivel: 7
} }]);
const server = createEdgeServer({
  replica, token: "0".repeat(64), captureLookup: true, tunnelToken: token,
  status: () => ({ sync: "ok", lastSync: new Date().toISOString() })
});
// Only the sealed lookup is reachable even if the known synthetic local token is sent.
const handler = server.listeners("request")[0];
server.removeAllListeners("request");
server.on("request", (req, res) => {
  if (req.url === "/capture/tunnel" && req.method === "POST") return handler(req, res);
  res.writeHead(404).end();
});
server.listen(18746, "127.0.0.1", () => console.log("SQLite fictício pronto para o túnel."));
