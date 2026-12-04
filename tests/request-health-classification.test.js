import test from "node:test";
import assert from "node:assert/strict";
import {recordRequestHealth,requestHealthSnapshot} from "../src/request-health.js";

test("HTTP 504 and other failures have actionable, data-free categories",()=>{
  const started=performance.now();
  recordRequestHealth("stock-sync",started,{status:504,attempt:2});
  recordRequestHealth("transfer-sync",started,{status:503});
  recordRequestHealth("stock-sync",started,{status:429});
  recordRequestHealth("stock-sync",started,{status:0});
  const entries=requestHealthSnapshot().slice(-4);
  assert.deepEqual(entries.map(e=>e.category),["gateway-timeout","server-error","rate-limit","network-error"]);
  for(const entry of entries) {
    assert.equal(typeof entry.at,"string");
    assert.ok(entry.latencyMs>=0);
    assert.equal("url" in entry,false);
    assert.equal("requestBody" in entry,false);
    assert.equal("token" in entry,false);
  }
});

test("system health summary surfaces gateway timeouts without request payloads",async()=>{
  const {readFile}=await import("node:fs/promises");
  const source=await readFile(new URL("../script.js",import.meta.url),"utf8");
  assert.match(source,/ALERTA:.*HTTP 504 nas últimas consultas/);
  assert.match(source,/Verifique a conectividade e a saúde do Supabase\/Vercel/);
  assert.match(source,/requestHealthSnapshot\(\)\.slice\(-12\)/);
});
