import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { refreshCaptureInternet } from "./capture-internet.mjs";

const data = join(homedir(), ".local/share/wms-edge/data");
const database = join(data, "internet-vdcg.sqlite");
const tokenFile = join(data, "internet-vdcg.token");
let delay = 30_000;
let last = "";
while (true) {
  let status;
  try {
    const token = (await readFile(tokenFile, "utf8")).trim();
    status = { ok: true, ...(await refreshCaptureInternet(database, token)) };
    delay = 900_000;
  } catch {
    status = { ok: false, message: "Cópia preservada. Nova tentativa após a espera." };
    delay = Math.min(900_000, delay * 2);
  }
  const text = JSON.stringify(status);
  if (text !== last) console.log(text);
  last = text;
  if (process.argv.includes("--once")) {
    if (!status.ok) process.exitCode = 1;
    break;
  }
  await wait(delay);
}
