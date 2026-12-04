import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
test("ambientação has one multi-PDF/ZIP upload per cycle and no direct inventory writes",async()=>{
 const view=await readFile(new URL("../src/ambientacao-view.js",import.meta.url),"utf8");
 assert.equal((view.match(/type="file" multiple/g)||[]).length,1);
 assert.equal((view.match(/accept="\.pdf,\.zip,\.csv,\.json/g)||[]).length,1);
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

test("ambientação uses one current-cycle upload and automatically restores saved plan",async()=>{
 const view=await readFile(new URL("../src/ambientacao-view.js",import.meta.url),"utf8");
 const service=await readFile(new URL("../src/ambientacao-service.js",import.meta.url),"utf8");
 const unique=await readFile(new URL("../supabase/migrations/20261204190000_wms_ambientacao_one_active_cycle.sql",import.meta.url),"utf8");
 assert.doesNotMatch(view,/data-ambientacao="previous"/);
 assert.doesNotMatch(view,/Guia[s]? anteriores|comparar ciclos/);
 assert.match(view,/resumeActiveCycle\(\)/);
 assert.match(view,/getActiveAmbientacaoPlan\(client,vd\)/);
 assert.match(view,/Ciclo ativado e salvo no WMS/);
 assert.match(view,/Os PDFs não precisam ser anexados novamente/);
 assert.match(view,/if\(!saved\)throw new Error\("Ative e guarde o ciclo/);
 assert.match(service,/\.in\("status",\["RASCUNHO","EM_ANDAMENTO"\]\)/);
 assert.match(unique,/CREATE UNIQUE INDEX IF NOT EXISTS/i);
 assert.match(unique,/WHERE status IN \('RASCUNHO','EM_ANDAMENTO'\)/);
});
