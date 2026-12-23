import test from "node:test";
import assert from "node:assert/strict";
import { fetchWithDeadline, lookupLoginEmail, retryLoginLookup } from "../src/auth.js";

function platform(fetch) { return { fetch, AbortController: globalThis.AbortController, setTimeout, clearTimeout }; }

test("lookup is anonymous and independent of previous persisted sessions", async () => {
  const p = platform(async (url, options) => {
    assert.equal(url, "https://example.supabase.co/rest/v1/rpc/wms_resolve_login_email");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.headers.apikey, "sb_publishable_example");
    assert.equal(options.headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(options.body), { p_identifier: "admin" });
    return { ok: true, status: 200, json: async () => "admin@example.test" };
  });
  assert.deepEqual(await lookupLoginEmail("https://example.supabase.co", "sb_publishable_example", "admin", p), { data: "admin@example.test", error: null, status: 200 });
});

test("legacy public key and HTTP errors preserve status, never appear as a missing user", async () => {
  const p = platform(async (_, options) => {
    assert.equal(options.headers.Authorization, "Bearer eyJ.example.public");
    return {ok:false, status:503};
  });
  const result = await lookupLoginEmail("https://example.supabase.co", "eyJ.example.public", "admin", p);
  assert.equal(result.status, 503);
  assert.equal(result.error.status, 503);
  assert.equal(result.data, null);
});

test("read retries a temporary failure once", async () => {
  let calls = 0;
  const result = await retryLoginLookup(async () => ++calls === 1 ? {error:{status:503},status:503} : {data:"admin@example.test",error:null}, (_, status) => status === 503, async () => {});
  assert.equal(calls,2);
  assert.equal(result.data,"admin@example.test");
});

test("fetch works without AbortSignal.timeout or AbortSignal.any and forwards abort", async () => {
  const outer = new globalThis.AbortController();
  const p = platform(async (_, options) => {
    assert.equal(options.signal.aborted,false);
    outer.abort();
    assert.equal(options.signal.aborted,true);
    return "response";
  });
  assert.equal(await fetchWithDeadline("https://example.test", {signal:outer.signal}, 100, p),"response");
});

test("fetch deadline rejects and aborts a hanging request", async () => {
  let received;
  const p = platform(async (_, options) => { received = options.signal; return new Promise(() => {}); });
  await assert.rejects(fetchWithDeadline("https://example.test", {}, 5, p), /Tempo limite/);
  assert.equal(received.aborted,true);
});
