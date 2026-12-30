import test from "node:test";
import assert from "node:assert/strict";
import { copyFile, link, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerBackup, verifyBackup } from "../edge-server/backup/manifest.mjs";

test("verificação distingue integridade, restauração e autorização de remoção", async () => {
  const directory = await mkdtemp(join(tmpdir(), "wms-edge-test-"));
  try {
    const primary = join(directory, "primary.age");
    const second = join(directory, "second.age");
    const sameFile = join(directory, "same.age");
    const manifest = join(directory, "manifest.json");
    await writeFile(primary, "conteúdo fictício");
    await copyFile(primary, second);
    await link(primary, sameFile);
    await registerBackup(primary, manifest);
    assert.deepEqual(await verifyBackup(manifest, primary, second), {
      checksumVerified: true,
      separateFiles: true,
      independentStorageVerified: false,
      restoreVerified: false,
      removalAuthorized: false
    });
    await assert.rejects(verifyBackup(manifest, primary, sameFile), /mesmo arquivo/);
    await writeFile(second, "erro");
    await assert.rejects(verifyBackup(manifest, primary, second), /divergente/);
    await assert.rejects(verifyBackup(manifest, primary, join(directory, "ausente")), { code: "ENOENT" });
    const wrongProject = JSON.parse(await readFile(manifest, "utf8"));
    wrongProject.project = "projeto-incorreto";
    await writeFile(manifest, JSON.stringify(wrongProject));
    await assert.rejects(verifyBackup(manifest, primary, second), /incompatível/);
    await assert.rejects(registerBackup(primary, manifest), { code: "EEXIST" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
