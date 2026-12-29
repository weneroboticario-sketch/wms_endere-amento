import test from "node:test";
import assert from "node:assert/strict";
import { checkWmsAvailability } from "../scripts/wms-availability-probe.mjs";

const config = { configured: true, url: "https://bzqulgdtfpcmkyaldssy.supabase.co", key: "sb_publishable_test" };

test("reports separate probes and excludes public key and response bodies", async () => {
  const checks = await checkWmsAvailability(async (url, options) => {
    if (url.endsWith("supabase-config")) return globalThis.Response.json(config);
    if (url.endsWith("/health")) return globalThis.Response.json({status:"ok"});
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.apikey, config.key);
    return globalThis.Response.json(null);
  });
  assert.equal(checks.length, 3);
  assert.ok(checks.every(check => check.ok));
  assert.ok(!JSON.stringify(checks).includes(config.key));
});

test("a healthy Auth endpoint does not mask an unavailable username lookup", async () => {
  const checks = await checkWmsAvailability(async (url) => {
    if (url.endsWith("supabase-config")) return globalThis.Response.json(config);
    if (url.endsWith("/health")) return globalThis.Response.json({status:"ok"});
    throw Error("timeout");
  });
  assert.equal(checks.find(check => check.component === "supabase_auth").ok, true);
  assert.equal(checks.find(check => check.component === "supabase_login_lookup").ok, false);
});

test("foreign projects and privileged keys are never used in a probe", async () => {
  for (const bad of [{...config,url:"https://another.supabase.co"}, {...config,key:"sb_secret_test"}]) {
    const checks = await checkWmsAvailability(async (url, options) => {
      if (url.endsWith("supabase-config")) return globalThis.Response.json(bad);
      assert.ok(url.endsWith("/health"));
      assert.deepEqual(options.headers, {});
      return globalThis.Response.json({status:"ok"});
    });
    assert.equal(checks.find(check => check.component === "supabase_login_lookup").http, null);
  }
});
