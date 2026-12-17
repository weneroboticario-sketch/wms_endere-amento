import assert from "node:assert/strict";
import test from "node:test";
import { stockImportNoticesHtml, stockImportSummaryHtml } from "../src/stock-import-notice.js";
import { transferPreviewRowsHtml } from "../src/transfer-preview.js";

const current = "Loja · Última importação: 17/12/2026, 10:30:00 (presente na última carga)";
const absent = "Captação · Ausente na carga completa — última importação registrada: 16/12/2026, 08:00:00";

test("only exceptional SKU notices appear in the preview and all text is escaped", () => {
  assert.equal(stockImportNoticesHtml(current, { exceptionsOnly: true }), "");
  assert.match(stockImportNoticesHtml(current), /17\/12\/2026/);
  assert.match(stockImportNoticesHtml(absent, { exceptionsOnly: true }), /Ausente na carga.*16\/12\/2026/);
  assert.doesNotMatch(stockImportNoticesHtml('<script> · erro'), /<script>/);
});

test("compact preview keeps each operational quantity in its own cell", () => {
  const html = transferPreviewRowsHtml([{
    sku: "01314", description: "<Produto>", requestedQty: 25, storeAvailable: 0, captureAvailable: null,
    suggestedStoreQty: 0, suggestedCaptureQty: 12, quantityShortage: 13,
    suggestedLocation: "R03-RK01-L01-D", previewStockFreshness: current + " | " + absent
  }], { formatQty: String, originLabel: () => "Captação", locationLabel: item => item.suggestedLocation });
  assert.equal((html.match(/<td/g) || []).length, 10);
  assert.deepEqual([...html.matchAll(/transfer-preview-number">([^ <]+)/g)].map(match => match[1]), ["25", "0", "—", "0", "12"]);
  assert.match(html, /Faltam 13/);
  assert.doesNotMatch(html, /17\/12\/2026|<Produto>/);
});

test("base summary uses the latest import entries for the active warehouse only", () => {
  const html = stockImportSummaryHtml([
    { warehouse_code: "VDCO", source_type: "LOJA", finished_at: "wrong" },
    { warehouse_code: "VDCG", source_type: "LOJA", finished_at: "correct" }
  ], "VDCG", String);
  assert.match(html, /Loja<\/strong> correct/);
  assert.match(html, /Captação<\/strong> Sem data/);
  assert.doesNotMatch(html, /wrong/);
});
