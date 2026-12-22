import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../script.js",import.meta.url),"utf8");
function fn(name) {
  const match=source.match(new RegExp("  (?:async )?function "+name+"\\([^]*?\\n  }"));
  assert.ok(match,name);
  return match[0];
}
function harness(options={}) {
  const events=[], errors=[], elements=new Map(), recent=new Map();
  const statuses=[];
  const input={value:"51261",focus(){},setSelectionRange(start,end){this.selection=[start,end];}};
  elements.set("skuSearchInput",input);
  let stockCalls=0,addressCalls=0;
  const ctx=vm.createContext({
    document:{activeElement:input},
    window:{AbortController:globalThis.AbortController,setTimeout,clearTimeout,matchMedia:()=>({matches:false})}, performance, Date, Promise,
    authState:{currentUser:{id:"user",role:"ADMIN"}},skuAddressController:null,skuSearchRequestSeq:0,skuSearchTimer:null,lastSkuSearch:"",
    activeWarehouseCode:()=>"VDCG",canAccessScreen:()=>true,getActiveScreenId:()=>"consultaSku",
    $:id=>{if(!elements.has(id))elements.set(id,{replaceChildren(){},hidden:true});return elements.get(id);},
    firstSkuValue:s=>s,normalizeSkuKey:s=>s,findBySku:()=>[],isAttendant:()=>false,
    skuRecentStock:recent,stockState:{positionCache:{}},stockCacheKey:()=>"",fastSkuPreview(){},
    supabaseDb:null,showOfficialSkuImage:async()=>{},findProductName:()=>"",refreshStockFreshness:async()=>{},
    clearSkuSearchInput(){input.value="";},recordPerformanceMetric(){},setStatus(_id,message,tone){statuses.push({message,tone});},
    canUseNetwork:()=>!options.offline,isSupabaseReady:()=>true,isServiceRestricted:e=>e.status===402,
    isCancelledRequest:e=>e.code==="57014"||e.name==="AbortError",
    isSupabaseTransientNetworkError:e=>/failed to fetch/i.test(e.message),delay:()=>Promise.resolve(),
    fetchSkuStockDirect:async ()=>{stockCalls++;if(options.stockError && stockCalls<=options.stockErrorCount)throw options.stockError;return [{available:0}];},
    fetchCurrentSkuAddresses:async ()=>{addressCalls++;if(options.addressError)throw options.addressError;return options.missing ? [] : [{location:"R01-RK08-L03-C"}];},
    refreshProductNamesForBindings(){},buildStockSuggestion:(_sku,_qty,positions)=>({available:positions[0].available,baseFound:!options.missing}),
    nowIso:()=>new Date().toISOString(),renderSkuOperationalHub:(_sku,locations,view,error,opts)=>events.push({locations,view,error,opts}),
    loadSkuImportMetadata:async ()=>{if(options.metadataError)throw Error("metadata");},
    addHistory(){},recordPerformanceError:(label)=>errors.push(label)
  });
  for(const name of ["skuBoundedRead","skuReadWithRecovery","renderFastSkuSearch"])vm.runInContext(fn(name),ctx);
  return {ctx,events,errors,recent,input,statuses,calls:()=>({stockCalls,addressCalls})};
}
test("server timeout gets one retry; verified zero remains verified",async()=>{
  const h=harness({stockError:Object.assign(Error("statement timeout"),{code:"57014"}),stockErrorCount:1});
  await h.ctx.renderFastSkuSearch();
  assert.equal(h.calls().stockCalls,2);
  assert.equal(h.events.at(-1).view.available,0);
  assert.equal(h.events.at(-1).error,"");
  assert.equal(h.events.at(-1).opts.addressConfirmed,true);
});
test("metadata and address failures cannot revoke confirmed stock",async()=>{
  const h=harness({metadataError:true,addressError:Object.assign(Error("statement timeout"),{code:"57014"})});
  await h.ctx.renderFastSkuSearch();
  assert.equal(h.calls().addressCalls,2);
  assert.equal(h.events.at(-1).error,"");
  assert.equal(h.events.at(-1).opts.addressConfirmed,false);
  assert.ok(h.errors.includes("consulta-sku-metadados"));
});
test("persistent failure stays unconfirmed even with cached zero",async()=>{
  const h=harness({stockError:Object.assign(Error("statement timeout"),{code:"57014"}),stockErrorCount:2});
  h.recent.set("user:VDCG:ADMIN:51261",{positions:[{available:0}],at:"2026-12-16T14:25:58Z"});
  await h.ctx.renderFastSkuSearch();
  assert.equal(h.calls().stockCalls,2);
  assert.ok(h.events.at(-1).error);
  assert.equal(h.events.at(-1).opts.cachedStock,true);
});
test("permission failure does not retry; cancelled requests do not start",async()=>{
  const h=harness({stockError:Object.assign(Error("permission denied"),{status:403}),stockErrorCount:2});
  await h.ctx.renderFastSkuSearch();
  assert.equal(h.calls().stockCalls,1);
  assert.ok(h.events.at(-1).error);
  const controller=new globalThis.AbortController();controller.abort();
  let calls=0;
  await assert.rejects(h.ctx.skuReadWithRecovery(controller.signal,()=>true,()=>{calls++;}),{name:"AbortError"});
  assert.equal(calls,0);
});

test("consulted SKU stays selected for the next scan",async()=>{
  const h=harness();
  await h.ctx.renderFastSkuSearch();
  assert.equal(h.input.value,"51261");
  assert.deepEqual(h.input.selection,[0,5]);
});
test("a confirmed missing SKU does not look like a successful balance check",async()=>{
  const h=harness({missing:true});
  await h.ctx.renderFastSkuSearch();
  assert.match(h.statuses.at(-1).message,/51261 não encontrado/);
  assert.equal(h.statuses.at(-1).tone,"warning");
});
