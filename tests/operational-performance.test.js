import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const source = readFileSync(new URL("../script.js", import.meta.url), "utf8");
function extract(context, names) {
  for (const name of names) {
    const fn = source.match(new RegExp("  (?:async )?function " + name + "\\([^]*?\\n  }"))?.[0];
    assert.ok(fn, name);
    vm.runInContext(fn, context);
  }
}
function catalog(record) {
  let calls = 0, writes = 0;
  const context = vm.createContext({
    authState: { currentUser: { id: "a", role: "OPERADOR" } },
    productCatalogEpoch: 0, PRODUCT_REFERENCE_TTL_MS: 1800000,
    cacheGet: async () => record,
    cacheSet: async () => { writes++; },
    performProductCatalogWithAuthRecovery: async () => { calls++; return [{ sku: "2", product_name: "Novo" }]; }
  });
  extract(context, ["productCatalogStorageKey", "readPersistentProductCatalog"]);
  return { context, get calls(){return calls}, get writes(){return writes} };
}
test("catalog persisted per user and role avoids network while fresh", async () => {
  const h = catalog({updatedAt:new Date().toISOString(),value:{scope:"a:OPERADOR:products",rows:[{sku:"1",product_name:"Produto"}]}});
  const data = await h.context.readPersistentProductCatalog("a:OPERADOR:products");
  assert.equal(data[0].sku, "1"); assert.equal(h.calls,0); assert.equal(h.writes,0);
  assert.equal(h.context.productCatalogStorageKey("a:OPERADOR:products"), h.context.productCatalogStorageKey("b:OPERADOR:products")); // bounded device storage
  await assert.rejects(h.context.readPersistentProductCatalog("b:OPERADOR:products"), /sessão atual/);
  h.context.authState.currentUser = {id:"b",role:"OPERADOR"};
  const other = await h.context.readPersistentProductCatalog("b:OPERADOR:products");
  assert.equal(other[0].sku,"2"); assert.equal(h.calls,1);
});
test("expired catalog refreshes from server; no stale quantities involved", async () => {
  const h = catalog({updatedAt:new Date(Date.now()-1800001).toISOString(),value:{scope:"a:OPERADOR:products",rows:[{sku:"1",product_name:"Produto"}]}});
  const data = await h.context.readPersistentProductCatalog("a:OPERADOR:products");
  assert.equal(data[0].sku,"2"); assert.equal(h.calls,1); assert.equal(h.writes,1);
});
function stock() {
  let next = 0, renders = 0, bases = 0, invalidations = [], timers = new Map();
  let screen="reposicao";
  const ctx = vm.createContext({
    IS_CP_ALAMO:false, stockState:{positionCache:{"other":1},importing:false},stockCacheGeneration:0,
    realtimeState:{stockRefreshTimer:null,stockViewsDirty:false,active:true},
    window:{setTimeout:(fn)=>{timers.set(++next,fn);return next},clearTimeout:id=>timers.delete(id)},
    document:{hidden:false},activeWarehouseCode:()=>"VDCG",getActiveScreenId:()=>screen,
    invalidateStockCacheForWarehouseSource:(w,s,sku)=>invalidations.push([w,s,sku[0]]),
    renderReplenishment:()=>{renders++}, refreshStockOperationalData:async()=>{bases++},
    recordPerformanceError:()=>{}
  });
  extract(ctx,["scheduleStockRealtimeRefresh","scheduleStockViewRefresh"]);
  return {ctx,timers,invalidations,get renders(){return renders},get bases(){return bases},setScreen:s=>screen=s,flush:()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn()}}};
}
const insert = n=>({eventType:"INSERT",new:{codigo_material:String(n),source_type:"CAPTACAO",warehouse_code:"VDCG"}});
test("1000 stock events invalidate immediately but only render the visible queue once per burst",()=>{
  const h=stock();
  for(let i=0;i<1000;i++)h.ctx.scheduleStockRealtimeRefresh(insert(i));
  assert.equal(h.invalidations.length,1000);assert.equal(h.timers.size,1);assert.equal(h.renders,0);
  h.flush();assert.equal(h.renders,1);assert.equal(h.ctx.realtimeState.stockViewsDirty,false);
});
test("unknown old identity invalidates all; hidden tabs defer painting until visible",()=>{
  const h=stock();h.ctx.document.hidden=true;
  h.ctx.scheduleStockRealtimeRefresh({eventType:"UPDATE",old:{id:"x"},new:insert(1).new});
  assert.equal(Object.keys(h.ctx.stockState.positionCache).length,0);assert.equal(h.ctx.stockCacheGeneration,1);assert.equal(h.timers.size,0);
  h.ctx.document.hidden=false;h.ctx.scheduleStockViewRefresh();h.flush();assert.equal(h.renders,1);
});
test("stock events bypass transfer cache and task rendering only in WMS",()=>{
  const start=source.indexOf('if (!IS_CP_ALAMO && payload && payload.table === "wms_stock_positions")');
  const body=source.slice(start,start+350);
  assert.match(body,/scheduleStockRealtimeRefresh\(payload\);[\s\S]*?return;/);
  assert.ok(start>0);
});
test("SKU metadata checks are throttled, import and periodic checks remain direct",async()=>{
  assert.match(source,/loadSkuImportMetadata\(positions,warehouse\), refreshStockFreshness\(30000\)/);
  assert.match(source,/await refreshStockOperationalData\(\);\s*await refreshStockFreshness\(\)/);
  let calls=0;
  const ctx=vm.createContext({IS_CP_ALAMO:false,authState:{currentUser:{id:"a"}},isSupabaseReady:()=>true,canUseNetwork:()=>true,
    stockFreshnessState:{confirmedAt:Date.now(),loading:false,generation:0,batches:[]},activeWarehouseCode:()=>"VDCG",
    renderStockFreshnessAlert:()=>{},renderTransferPreviewImportSummary:()=>{},getActiveScreenId:()=>"consultaSku",
    supabaseDb:{from:()=>{calls++;const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>Promise.resolve({data:[]})};return q}},
    recordPerformanceError:()=>assert.fail("unexpected")
  });
  extract(ctx,["refreshStockFreshness"]);
  await ctx.refreshStockFreshness(30000);assert.equal(calls,0);
  await ctx.refreshStockFreshness();assert.equal(calls,2);
});
