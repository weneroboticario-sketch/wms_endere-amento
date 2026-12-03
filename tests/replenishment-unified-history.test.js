import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const sql = readFileSync(new URL("../supabase/migrations/20261203140832_wms_replenishment_unified_history_view.sql", import.meta.url),"utf8");
const js = readFileSync(new URL("../src/replenishment-history.js",import.meta.url),"utf8");
const script = readFileSync(new URL("../script.js",import.meta.url),"utf8");
const html = readFileSync(new URL("../index.html",import.meta.url),"utf8");

test("view de historico preserva original e evita repeticao do resumo", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create table public.wms_replenishment_requests (
        id text primary key, warehouse_code text, codigo_material text, nome_material text,
        status text, quantidade_solicitada numeric, quantidade_atendida numeric,
        solicitado_por_id text, solicitado_por_nome text, responsavel_id text,
        responsavel_nome text, created_at timestamptz, updated_at timestamptz,
        finished_at timestamptz, export_batch_id text, is_deleted boolean default false
      );
      create table public.wms_replenishment_compact_history (
        request_id text primary key, warehouse_code text, sku text, product_name text,
        source_status text, requested_qty numeric, fulfilled_qty numeric,
        requester_id text, requester_name text, responsible_id text, responsible_name text,
        requested_at timestamptz, completed_at timestamptz, source_export_batch_id text,
        task_history_event_count bigint default 0
      );
      insert into public.wms_replenishment_requests(id,warehouse_code,codigo_material,nome_material,status)
      values ('old','VDCG','01234','Antigo','CONCLUIDO'),
             ('new','VDCG','54321','Novo','CONCLUIDO'),
             ('open','VDCG','12345','Pendente','PENDENTE');
      insert into public.wms_replenishment_compact_history
        (request_id,warehouse_code,sku,product_name,source_status)
      values ('old','VDCG','01234','Antigo','CONCLUIDO'),
             ('removed','VDCG','00002','Apagado','CONCLUIDO');
    `);
    await db.exec(sql);
    const rows=(await db.query("select request_id,sku,record_source from public.wms_replenishment_history_unified order by request_id")).rows;
    assert.deepEqual(rows, [
      {request_id:"new",sku:"54321",record_source:"operational"},
      {request_id:"old",sku:"01234",record_source:"operational"},
      {request_id:"removed",sku:"00002",record_source:"compact"}
    ]);
    const policy=(await db.query(`select reloptions,has_table_privilege('anon',oid,'select') anon_read,has_table_privilege('authenticated',oid,'select') auth_read
      from pg_class where oid='public.wms_replenishment_history_unified'::regclass`)).rows[0];
    assert.ok(policy.reloptions.includes("security_invoker=true"));
    assert.equal(policy.anon_read,false);
    assert.equal(policy.auth_read,true);
  } finally { await db.close(); }
});

test("historico paginado em uma tela, sem recarregar antigos na fila", () => {
  assert.match(script, /createReplenishmentHistoryController/);
  assert.match(script, /\.or\("referencia_tipo\.neq\.REPOSICAO,referencia_tipo\.is\.null"\)/);
  assert.match(html, /id="taskCenterReplenishmentHistory"/);
  assert.match(js, /wms_replenishment_history_unified/);
  assert.match(js, /const PAGE_SIZE = 40/);
  assert.match(js, /\.eq\("warehouse_code",currentScope\)/);
  assert.match(js, /\.range\(offset,offset \+ PAGE_SIZE - 1\)/);
  assert.doesNotMatch(js, /\.delete\(|\.update\(|\.insert\(/);
});
