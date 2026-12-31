import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";

export function sealQuery(value, token, direction) {
  if (!/^[a-f0-9]{64}$/.test(token ?? "")) throw new Error("Chave do túnel inválida.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(token, "hex"), iv);
  cipher.setAAD(Buffer.from("wms-vdcg-v1:" + direction));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function openQuery(encoded, token, direction) {
  if (!/^[a-f0-9]{64}$/.test(token ?? "") || typeof encoded !== "string" ||
      encoded.length > 262144 || !/^[A-Za-z0-9_-]+$/.test(encoded)) {
    throw new Error("Mensagem do túnel inválida.");
  }
  const data = Buffer.from(encoded, "base64url");
  if (data.length < 29) throw new Error("Mensagem do túnel incompleta.");
  const decipher = createDecipheriv("aes-256-gcm", Buffer.from(token, "hex"), data.subarray(0, 12));
  decipher.setAAD(Buffer.from("wms-vdcg-v1:" + direction));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8"));
}
