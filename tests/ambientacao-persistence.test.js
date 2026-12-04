import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
test("ambientação has one multi-PDF/ZIP upload per cycle and no direct inventory writes",async()=>{
 const view=await readFile(new URL("../src/ambientacao-view.js",import.meta.url),"utf8");
 assert.equal((view.match(/type="file" multiple/g)||[]).length,2);
 assert.equal((view.match(/accept="\.pdf,\.zip,\.csv,\.json/g)||[]).length,2);
 assert.match(view,/expandAmbientacaoInputs/);
 assert.match(view,/createAmbientacaoPlanRecord/);
 assert.match(view,/saveAmbientacaoPlanRecord/);
 assert.doesNotMatch(view,/\.from\("wms_transfers"\)|\.upsert\(|\.delete\(/);
});
test("server-side persisted plans are RLS protected and preserve published approvals",async()=>{
 const sql=await readFile(new URL("../supabase/migrations/20261204170000_wms_ambientacao_plans.sql",import.meta.url),"utf8");
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/i);
 assert.match(sql,/REVOKE ALL ON public\.wms_ambientacao_plans FROM PUBLIC, anon/i);
 assert.match(sql,/private\.can_access_warehouse\(warehouse_code\)/);
 assert.match(sql,/created_by=\(select auth\.uid\(\)\)/);
 assert.match(sql,/Aprovação exclusiva da liderança/);
 assert.match(sql,/Revisão desatualizada/);
 assert.match(sql,/Bipagem incompatível com SKU/);
 assert.match(sql,/Não altere SKU, guia, capacidade ou posição/);
 assert.doesNotMatch(sql,/DROP TABLE/i);
 assert.doesNotMatch(sql,/UPDATE public\.wms_stock_positions/i);
});
