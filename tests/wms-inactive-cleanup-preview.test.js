import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const path = new URL("../supabase/diagnostics/wms_inactive_cleanup_sample_guard_20261203.sql", import.meta.url);
const preview = readFileSync(path, "utf8");

test("amostragem de limpeza nao executa comandos destrutivos", () => {
  assert.match(preview, /BEGIN READ ONLY;/);
  assert.match(preview, /s\.active IS FALSE/);
  assert.match(preview, /s\.archived IS FALSE/);
  assert.match(preview, /COALESCE\(s\.record_hash,''\)=''/);
  assert.match(preview, /s\.updated_at < now\(\)-interval '90 days'/);
  assert.match(preview, /active_row\.codigo_material=c\.codigo_material/);
  assert.match(preview, /active_row\.active IS TRUE/);
  const body = preview.replace(/--[^\n]*/g, "");
  assert.doesNotMatch(body, /\b(?:DELETE|TRUNCATE|DROP|UPDATE|INSERT|ALTER)\b/i);
});

test("precondicoes excluem ativos, saldos, hashes, recentes, outras VDs e lotes inexistentes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.wms_stock_positions (
        id text primary key,warehouse_code text,source_type text,codigo_material text,
        codigo_endereco text,batch_id text,active boolean,archived boolean,
        total_fisico numeric,total_alocado numeric,total_disponivel numeric,
        record_hash text,updated_at timestamptz
      );
      create table public.wms_stock_import_batches (
        id text primary key,warehouse_code text,source_type text
      );
      insert into public.wms_stock_import_batches values ('batch1','VDCG','CAPTACAO');
      insert into public.wms_stock_positions values
        ('active','VDCG','CAPTACAO','01234','','batch1',true,false,0,0,0,'hash','2026-01-01'),
        ('eligible','VDCG','CAPTACAO','01234','','batch1',false,false,0,0,0,'','2026-01-01'),
        ('orphan-sku','VDCG','CAPTACAO','00002','','batch1',false,false,0,0,0,'','2026-01-01'),
        ('with-stock','VDCG','CAPTACAO','01234','','batch1',false,false,1,0,0,'','2026-01-01'),
        ('with-hash','VDCG','CAPTACAO','01234','','batch1',false,false,0,0,0,'hash','2026-01-01'),
        ('recent','VDCG','CAPTACAO','01234','','batch1',false,false,0,0,0,'','2099-01-01'),
        ('no-batch','VDCG','CAPTACAO','01234','','unknown',false,false,0,0,0,'','2026-01-01'),
        ('other-warehouse','VDCO','CAPTACAO','01234','','batch1',false,false,0,0,0,'','2026-01-01'),
        ('other-source','VDCG','LOJA','01234','','batch1',false,false,0,0,0,'','2026-01-01'),
        ('archived','VDCG','CAPTACAO','01234','','batch1',false,true,0,0,0,'','2026-01-01'),
        ('active-different-address','VDCG','CAPTACAO','00666','R01','batch1',true,false,0,0,0,'h','2026-01-01'),
        ('different-address','VDCG','CAPTACAO','00666','','batch1',false,false,0,0,0,'','2026-01-01');
    `);
    const sql = preview
      .replace("TABLESAMPLE SYSTEM (0.5)", "TABLESAMPLE SYSTEM (100)")
      .replace(/BEGIN READ ONLY;\s*SET LOCAL statement_timeout='6s';/, "")
      .replace(/COMMIT;\s*$/, "");
    const { rows } = await db.query(sql);
    assert.equal(Number(rows[0].inspected_in_sample), 4);
    assert.equal(Number(rows[0].with_live_same_sku_and_address), 2);
    assert.equal(Number(rows[0].without_live_counterpart_blocked), 2);
    assert.equal(Number(rows[0].with_import_batch), 3);
    assert.equal(Number(rows[0].without_batch_blocked), 1);
    assert.equal(Number(rows[0].passed_initial_checks_not_approved_to_delete), 1);
    const total = await db.query("select count(*)::integer as n from public.wms_stock_positions");
    assert.equal(total.rows[0].n, 12, "a previa nao deve remover nenhuma linha");
  } finally {
    await db.close();
  }
});
