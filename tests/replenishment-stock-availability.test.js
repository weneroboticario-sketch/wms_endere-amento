import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("fila de reposicao mostra saldo disponivel atual da CAPTACAO", async () => {
  const source = await readFile(new URL("../script.js", import.meta.url), "utf8");
  assert.match(source, /function replenishmentCurrentStockAvailable\(item\)/);
  assert.match(source, /stockCacheKey\(warehouse, "CAPTACAO", item\.codigoMaterial\)/);
  assert.match(source, /totalDisponivel/);
  assert.match(source, /replenishmentMetricHtml\("Disponível Estoque"/);
  assert.match(source, /stockAvailable === null \? "Consultando\.\.\." : formatQty\(stockAvailable\)/);
});

test("saldo da fila e carregado mesmo quando a localizacao ja esta conhecida", async () => {
  const source = await readFile(new URL("../script.js", import.meta.url), "utf8");
  const start = source.indexOf("function loadMissingReplenishmentRouteAddresses");
  const block = source.slice(start, start + 2200);
  assert.match(block, /hasOwnProperty\.call\(stockState\.positionCache, cacheKey\)/);
  assert.doesNotMatch(block, /!replenishmentRouteAddress\(item/);
});

test("grade desktop comporta as cinco metricas da reposicao", async () => {
  const css = await readFile(new URL("../style.css", import.meta.url), "utf8");
  assert.match(css, /\.replenishment-card-metrics\s*\{[\s\S]*?grid-template-columns:\s*repeat\(5, minmax\(0, 1fr\)\)/);
});
