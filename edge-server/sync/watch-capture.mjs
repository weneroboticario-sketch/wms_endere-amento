import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { consumeCaptureInbox } from "./capture-inbox.mjs";

const root = join(homedir(), ".local/share/wms-edge");
const data = join(root, "data");
const directory = join(homedir(), "storage/downloads/wms-vdcg-inbox");
const options = {
  directory,
  replica: join(data, "usb-vdcg.sqlite"),
  identity: join(data, "recebimento-vdcg-ed25519"),
  publicKey: await readFile(join(root, "sync/wms-vdcg-signer.pem"), "utf8")
};
let last = "";
while (true) {
  let state;
  try {
    const { checkpoint } = await consumeCaptureInbox(options);
    state = { ok: true, warehouse: "VDCG", source: "CAPTACAO", checkpoint };
  } catch {
    state = { ok: false, warehouse: "VDCG", source: "CAPTACAO", error: "aguardando pacote íntegro e sequencial" };
  }
  const message = JSON.stringify(state);
  if (message !== last) console.log(message);
  last = message;
  if (process.argv.includes("--once")) {
    if (!state.ok) process.exitCode = 1;
    break;
  }
  await wait(60_000);
}
