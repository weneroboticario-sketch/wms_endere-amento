import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const start = source.indexOf("  function classifyReplenishmentSuggestion(");
const end = source.indexOf("\n  function replenishmentSuggestionMatchesFilter", start);
assert.ok(start >= 0 && end > start);
const classify = new Function(source.slice(start, end) + "\nreturn classifyReplenishmentSuggestion;")();

test("embalagens não são sugeridas mesmo com saldo e sem endereço (46891)", () => {
  assert.equal(classify({ sellable: false, storeAvailable: 0, captureAvailable: 185, captureLocation: "" }), null);
  assert.equal(classify({ sellable: false, storeAvailable: 0, captureAvailable: 185, captureLocation: "R01-RK01-L01-A" }), null);
});

test("produtos continuam elegíveis com ou sem endereço quando há necessidade", () => {
  assert.equal(classify({ sellable: true, storeAvailable: 0, captureAvailable: 185, captureLocation: "R01-RK01-L01-A" }).type, "ABASTECER_LOJA");
  assert.equal(classify({ sellable: true, storeAvailable: 0, captureAvailable: 185, captureLocation: "" }).type, "CAPTACAO_POSITIVA_SEM_LOCALIZACAO");
  assert.equal(classify({ sellable: true, storeAvailable: 0, captureAvailable: 0, captureLocation: "" }), null);
});

test("exportação de sugestões também exige elegibilidade comercial", () => {
  const exportStart = source.indexOf("async function exportReplenishmentSuggestions()");
  const exportEnd = source.indexOf("function isMissingStockTableError", exportStart);
  assert.match(source.slice(exportStart, exportEnd), /alert\.sellable === true && Number\(alert\.suggestedReplenishmentQty \|\| 0\) > 0/);
});
