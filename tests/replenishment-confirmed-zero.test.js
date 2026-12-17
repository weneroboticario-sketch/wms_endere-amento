import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("SKU 87064 accepts confirmed zero and rejects missing, unknown, and negative balances", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema private;
      create table wms_stock_positions (warehouse_code text, source_type text,
        codigo_material text, active boolean, total_disponivel numeric);
      create table requests (warehouse_code text, codigo_material text, status text,
        is_deleted boolean, archived boolean, observacao text);
      insert into wms_stock_positions values
        ('VDCG','CAPTACAO','087064',true,0),
        ('VDCO','CAPTACAO','87064',true,-1),
        ('VDAR','CAPTACAO','87064',true,null),
        ('VDSI','CAPTACAO','87064',false,0);
    `);
    const migration = new URL("../supabase/migrations/20261218100000_wms_allow_confirmed_zero_replenishment.sql", import.meta.url);
    await db.exec(await readFile(migration, "utf8"));
    await db.exec(`create trigger guard before insert on requests
      for each row execute function private.guard_wms_replenishment_available_stock()`);
    const request = (warehouse) => db.query(
      "insert into requests values ($1, '87064', 'PENDENTE', false, false, 'Recebido') returning observacao",
      [warehouse]
    );
    assert.match((await request("VDCG")).rows[0].observacao, /^Recebido \| Saldo sistêmico confirmado em zero/);
    await assert.rejects(request("VDCO"), /sem saldo disponível/);
    await assert.rejects(request("VDAR"), /não confirmado/);
    await assert.rejects(request("VDSI"), /não confirmado/);
    assert.equal((await db.query("select count(*) from requests")).rows[0].count, 1);
  } finally {
    await db.close();
  }
});
