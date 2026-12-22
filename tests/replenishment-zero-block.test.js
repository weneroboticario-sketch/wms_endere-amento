import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const script = readFileSync(new URL("../script.js", import.meta.url), "utf8");
const helper = readFileSync(new URL("../src/replenishment.js", import.meta.url), "utf8");
const migration = readFileSync(new URL("../supabase/migrations/20261222172136_wms_restore_replenishment_positive_balance_guard.sql", import.meta.url), "utf8");

test("WMS blocks confirmed zero and negative balances, positive and CP remain unaffected", () => {
  const h = helper.match(/function replenishmentHasNoAvailableStock\([^]*?\n}/)[0];
  const g = script.match(/function replenishmentStockBlocked\([^]*?\n  }/)[0];
  const ctx = vm.createContext({ IS_CP_ALAMO: false });
  vm.runInContext(h + "\n" + g, ctx);
  for (const n of [0,"0",-1,"-2"]) assert.equal(ctx.replenishmentStockBlocked(n),true);
  assert.equal(ctx.replenishmentStockBlocked(1),false);
  ctx.IS_CP_ALAMO=true;
  assert.equal(ctx.replenishmentStockBlocked(0),false);
});
test("no zero-balance exception remains and stock verification stays accessible", () => {
  assert.doesNotMatch(script,/replenishmentAllowsConfirmedZero|Saldo 0 — solicitação permitida/);
  assert.match(script,/create\.disabled=stockUnverified \|\| noAvailableStock \|\| suggestion\.captureFound===false/);
  assert.match(script,/appendReplenishmentVerificationTools\(actions,sku,"CONSULTA_SKU"/);
  assert.match(script,/data\.productInfo && replenishmentStockBlocked\(data\.productInfo\.captureBalance\)/);
});
test("database guard checks known balance and rejects nonpositive aggregate", () => {
  assert.match(migration,/if v_available is null or not v_all_balances_known then/);
  assert.match(migration,/if v_available <= 0 then/);
  assert.doesNotMatch(migration,/Saldo sistêmico confirmado em zero/);
});
