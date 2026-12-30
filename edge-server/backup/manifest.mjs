import { createHash } from "node:crypto";
import { open, readFile, realpath, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const project = "bzqulgdtfpcmkyaldssy";
const tables = ["public.wms_stock_positions", "public.wms_stock_import_batches"];

async function fingerprint(file) {
  const path = await realpath(file);
  const handle = await open(path, "r");
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || before.size <= 0n) throw new Error("Arquivo de backup vazio ou inválido.");
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk);
    const after = await handle.stat({ bigint: true });
    if (before.size !== after.size || before.mtimeNs !== after.mtimeNs || before.ctimeNs !== after.ctimeNs) {
      throw new Error("O arquivo mudou durante a verificação.");
    }
    return { path, device: after.dev, inode: after.ino, bytes: Number(after.size), sha256: hash.digest("hex") };
  } finally {
    await handle.close();
  }
}

export async function registerBackup(file, manifestPath) {
  const { bytes, sha256 } = await fingerprint(file);
  const manifest = { version: 1, project, tables, createdAt: new Date().toISOString(), bytes, sha256 };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx", mode: 0o600 });
  return manifest;
}

export async function verifyBackup(manifestPath, primaryPath, secondPath) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.version !== 1 || manifest.project !== project ||
      !Array.isArray(manifest.tables) || manifest.tables.join(",") !== tables.join(",") ||
      !Number.isSafeInteger(manifest.bytes) || manifest.bytes <= 0 || !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
    throw new Error("Manifesto incompatível com o escopo de estoque do WMS.");
  }
  const primary = await fingerprint(primaryPath);
  const second = await fingerprint(secondPath);
  if (primary.path === second.path ||
      (primary.inode !== 0n && primary.device === second.device && primary.inode === second.inode)) {
    throw new Error("As duas referências apontam para o mesmo arquivo.");
  }
  for (const copy of [primary, second]) {
    if (copy.bytes !== manifest.bytes || copy.sha256 !== manifest.sha256) {
      throw new Error("Cópia divergente ou incompleta.");
    }
  }
  return {
    checksumVerified: true,
    separateFiles: true,
    independentStorageVerified: false,
    restoreVerified: false,
    removalAuthorized: false
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [operation, first, second, third] = process.argv.slice(2);
  try {
    if (operation === "registrar" && first && second && !third) {
      console.log(JSON.stringify(await registerBackup(first, second)));
    } else if (operation === "verificar" && first && second && third) {
      console.log(JSON.stringify(await verifyBackup(first, second, third)));
    } else {
      throw new Error("Use registrar ARQUIVO MANIFESTO ou verificar MANIFESTO ARQUIVO SEGUNDA_COPIA.");
    }
  } catch (error) {
    console.error(error.code ? "Não foi possível acessar os arquivos do backup." : error.message);
    process.exitCode = 1;
  }
}
