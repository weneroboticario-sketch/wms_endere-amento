import test from "node:test";import assert from "node:assert/strict";import {readFile} from "node:fs/promises";import vm from "node:vm";
const source=await readFile(new URL("../script.js",import.meta.url),"utf8");
const body=source.slice(source.indexOf("  function skuUnifiedAddressModel("),source.indexOf("  function skuHubTile("));
const context=vm.createContext({normalizeLocation:v=>({valid:!!v,code:v.toUpperCase()})});vm.runInContext(body,context);
test("equal addresses merge; discrepancies and missing addresses stay visible",()=>{const a=context.skuUnifiedAddressModel("R01-RK08-L02-G","r01-rk08-l02-g",1);assert.equal(a.same,true);assert.equal(a.entries.length,1);const b=context.skuUnifiedAddressModel("R01-RK08-L02-G","R03-RK02-L01-A",2);assert.equal(b.mismatch,true);assert.equal(b.multiple,true);assert.equal(b.entries.length,2);const c=context.skuUnifiedAddressModel("","R03-RK02-L01-A",0);assert.equal(c.same,false);assert.equal(c.mismatch,false);assert.equal(c.entries.length,2);});
