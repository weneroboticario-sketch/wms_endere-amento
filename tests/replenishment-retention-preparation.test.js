import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const preparation = readFileSync(new URL("../supabase/migrations/20261203140052_wms_replenishment_compact_history_prepare_20261203.sql", import.meta.url), "utf8");

test("fila operacional nao inclui tarefas finalizadas", () => {
  const load = script.slice(script.indexOf("async function loadTaskCenterData"), script.indexOf("function renderTaskCenterSummary"));
  assert.match(load, /\.eq\("arquivada", false\)[\s\S]*?\.not\("status", "in", "\(CONCLUIDA,CANCELADA\)"\)/);
  assert.match(load, /\.or\("referencia_tipo\.neq\.REPOSICAO,referencia_tipo\.is\.null"\)/);
  assert.match(load, /\.in\("status", \["CONCLUIDA", "CANCELADA"\]\)/);
});

test("historico continua na interface de supervisao", () => {
  assert.match(html, /id="taskCenterViewArquivadas"[^>]*>Histórico<\/button>/);
  assert.match(html, /id="taskCenterRows"/);
  assert.match(html, /id="taskCenterHistoryRows"/);
  assert.match(html, /data-task-export/);
});

test("preparacao de historico nao apaga dados operacionais", () => {
  assert.match(preparation, /create table if not exists public\.wms_replenishment_compact_history/i);
  assert.match(preparation, /enable row level security/i);
  assert.match(preparation, /private\.can_access_warehouse\(warehouse_code\)/i);
  assert.match(preparation, /from public\.wms_replenishment_requests r/i);
  assert.match(preparation, /join public\.operacao_tarefas t/i);
  assert.doesNotMatch(preparation, /\b(?:delete\s+from|truncate\s+table|drop\s+table)\b/i);
});
