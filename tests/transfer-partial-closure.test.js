import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const context = vm.createContext({normalizeText: value => String(value || "").trim()});
for (const name of ["separationCollectionStatus", "isTransferItemNotSent", "isTransferItemSeparationClosed"]) {
  vm.runInContext(source.match(new RegExp("  function " + name + "\\([^]*?\\n  }"))[0], context);
}
test("4 of 6 remains open until the operator explicitly closes the missing quantity", () => {
  const item = {requestedQty:6, separatedQty:4, status:context.separationCollectionStatus(4, 6, false)};
  assert.equal(context.isTransferItemSeparationClosed(item), false);
  item.status = context.separationCollectionStatus(4, 6, true);
  item.pendingReason = "Sem estoque";
  assert.equal(item.separatedQty, 4);
  assert.equal(context.isTransferItemSeparationClosed(item), true);
  assert.equal(context.isTransferItemNotSent(item), false);
  assert.equal(context.separationCollectionStatus(0, 6, true), "FALTA_TOTAL");
  assert.equal(context.separationCollectionStatus(6, 6, false), "SEPARADO");
});
