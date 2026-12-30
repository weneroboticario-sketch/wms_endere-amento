import { execFile } from "node:child_process";
import { verify } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { applyCaptureDelta } from "./captacao-vdcg.mjs";

const run = promisify(execFile);
const packetPattern = /^wms-vdcg-(\d{12})\.json\.age$/;

export async function consumeCaptureInbox({ directory, replica, publicKey, identity, decrypt = decryptAge }) {
  const names = (await readdir(directory)).filter((name) => packetPattern.test(name)).sort();
  let processed = 0;
  let checkpoint = null;
  for (const name of names) {
    const signatureFile = join(directory, name + ".sig");
    let signature;
    try { signature = await readFile(signatureFile); } catch (error) {
      if (error.code === "ENOENT") break;
      throw error;
    }
    const ciphertext = await readFile(join(directory, name));
    if (ciphertext.length === 0 || ciphertext.length > 2_097_152 ||
        signature.length !== 64 || !verify(null, ciphertext, publicKey, signature)) {
      throw new Error("Pacote incompleto ou assinatura inválida.");
    }
    const delta = await decrypt(ciphertext, identity);
    const start = Number(name.match(packetPattern)[1]);
    if (delta.project !== "bzqulgdtfpcmkyaldssy" || delta.warehouse !== "VDCG" ||
        delta.source !== "CAPTACAO" || delta.from !== start || !Array.isArray(delta.events) ||
        delta.events.length > 500) throw new Error("Pacote fora do escopo.");
    checkpoint = applyCaptureDelta(replica, delta);
    processed++;
  }
  return { processed, checkpoint };
}

async function decryptAge(ciphertext, identity) {
  const child = run("age", ["-d", "-i", identity], {
    timeout: 15_000, maxBuffer: 2_097_152
  });
  child.child.stdin.on("error", () => {});
  child.child.stdin.end(ciphertext);
  return JSON.parse((await child).stdout);
}
