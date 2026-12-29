import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const script = await readFile(new URL("../script.js", import.meta.url), "utf8");
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("ATENDENTE can navigate only to SKU consultation and replenishment", () => {
  assert.match(script, /consultaSku: \[[^\]]*"ATENDENTE"[^\]]*\]/);
  assert.match(script, /reposicao: \[[^\]]*"ATENDENTE"[^\]]*\]/);
  ["dashboard", "bipagem", "etiquetas", "exportar", "transferencias", "usuarios", "baseEstoque"].forEach((screen) => {
    const line = script.match(new RegExp(`${screen}: \\[[^\\]]*\\]`));
    assert.ok(line, `missing permission declaration for ${screen}`);
    assert.doesNotMatch(line[0], /ATENDENTE/);
  });
});

test("attendant replenishment view contains only requests created by the current user", () => {
  assert.match(script, /function getReplenishmentRequestsForCurrentView\(\)[\s\S]*?request\.solicitadoPorId === authState\.currentUser\.id/);
  assert.match(script, /attendantView \? attendantReplenishmentCardHtml\(item\) : replenishmentCardHtml\(item\)/);
  assert.match(script, /if \(isAttendant\(\)\) \{[\s\S]*?replenishmentRequestCancellation/);
  assert.match(script, /Atendentes podem criar, acompanhar e solicitar o cancelamento dos proprios pedidos/);
});

test("request forms expose validated client priority", () => {
  assert.match(html, /name="replenishmentPriority"[^>]*value="CLIENTE"/);
  assert.match(html, /name="suggestionPriority"[^>]*value="CLIENTE"/);
  assert.match(script, /priority: priority/);
  assert.match(script, /normalizeReplenishmentPriority\(data\.priority\)/);
  assert.match(script, /replenishment-priority-badge/);
  assert.match(script, /function applyReplenishmentPriorityRoleView\(attendantView\)/);
  assert.match(script, /var priority = isAttendant\(\) \? normalizeReplenishmentPriority[\s\S]*? : "NORMAL";/);
  assert.match(html, /id="replenishmentClientPriorityOption"/);
  assert.match(html, /id="suggestionClientPriorityOption"/);
});

test("completed requests leave the active replenishment queue without losing metrics", () => {
  assert.match(script, /var allVisible = getReplenishmentRequestsForCurrentView\(\)/);
  assert.match(script, /var visible = allVisible\.filter\(isReplenishmentVisibleInActiveQueue\)/);
  assert.doesNotMatch(html, /data-replenishment-filter="CONCLUIDO"/);
  assert.doesNotMatch(html, /data-replenishment-filter="CANCELADO"/);
});

test("access request and user management expose the attendant profile", () => {
  assert.match(html, /id="requestRoleInput"[\s\S]*?value="ATENDENTE"/);
  assert.match(html, /id="userRoleInput"[\s\S]*?value="ATENDENTE"/);
  assert.match(script, /role_requested: requestedRole/);
});

test("attendant SKU views expose only store and available warehouse balances", () => {
  assert.match(script, /if \(attendantView\) \{\s*grid\.appendChild\(skuHubTile\("Saldo Loja",[\s\S]*?grid\.appendChild\(skuHubTile\("Quantidade disponivel", formatQty\(suggestion\.captureAvailable\)\)\);/);
  assert.match(script, /if \(!IS_CP_ALAMO \|\| isAttendant\(\)\) \{\s*\$\("skuResultCards"\)\.innerHTML = "";/);
  assert.match(script, /\$\("skuResultActions"\)\.hidden = isAttendant\(\);/);
  assert.match(script, /if \(isAttendant\(\)\) \{[\s\S]*?Saldo Loja[\s\S]*?product\.storeBalance[\s\S]*?Quantidade disponivel[\s\S]*?product\.captureBalance[\s\S]*?return;/);
});

test("attendant replenishment modal starts blank and hides operational stock details", () => {
  const modalSource = script.slice(script.indexOf("function openReplenishmentSuggestionModal"), script.indexOf("function closeReplenishmentSuggestionModal"));

  assert.match(modalSource, /Saldo Loja/);
  assert.match(modalSource, /Saldo disponivel/);
  assert.match(modalSource, /if \(!isAttendant\(\)\) \{[\s\S]*?Fisico CAPTACAO[\s\S]*?Alocado CAPTACAO[\s\S]*?Localizacao CAPTACAO/);
  assert.match(modalSource, /\$\("suggestionObservationInput"\)\.value = "";/);
  assert.doesNotMatch(modalSource, /suggestion\.alertMessage \|\| ""/);
});

test("attendant can request cancellation while warehouse staff sees the request", () => {
  assert.match(html, /data-replenishment-suggestion-close[^>]*>Nao solicitar<\/button>/);
  assert.match(script, /data-replenishment-request-cancellation/);
  assert.match(script, /request_wms_replenishment_cancellation/);
  assert.match(script, /Cancelamento solicitado ao estoque/);
  assert.match(script, /Atendente " \+ requester \+ " solicitou o cancelamento/);
  assert.match(script, /Confirmar cancelamento/);
  assert.match(script, /createReplenishmentNotification\(request, "cancellation_requested"\)/);
});
