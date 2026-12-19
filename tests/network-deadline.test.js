import test from "node:test";
import assert from "node:assert/strict";
import { createBoundedAuthFetch, installTimeoutCompatibility } from "../src/network-deadline.js";

test("legacy Android supports timeout without native AbortSignal.timeout", async () => {
  const LegacySignal = {};
  installTimeoutCompatibility(LegacySignal, globalThis.AbortController);
  const signal = LegacySignal.timeout(5);
  await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true }));
  assert.equal(signal.aborted, true);
});
test("auth request is aborted at the deadline with no retry", async () => {
  let calls = 0;
  const fetcher = createBoundedAuthFetch((_url, { signal }) => new Promise((_, reject) => {
    calls++;
    signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
  }), 5);
  await assert.rejects(fetcher("https://example.test/auth/v1/token"), /aborted/);
  assert.equal(calls, 1);
});
test("caller cancellation is propagated and non-auth calls are unchanged", async () => {
  const parent = new globalThis.AbortController();
  let received;
  const fetcher = createBoundedAuthFetch((_url, options) => { received = options; return Promise.resolve("ok"); });
  parent.abort();
  assert.equal(await fetcher("https://example.test/auth/v1/token", { signal: parent.signal }), "ok");
  assert.equal(received.signal.aborted, true);
  const options = { signal: parent.signal };
  await fetcher("https://example.test/rest/v1/products", options);
  assert.equal(received, options);
});
test("native timeout is preserved", () => {
  const native = () => {};
  const type = { timeout: native };
  installTimeoutCompatibility(type, globalThis.AbortController);
  assert.equal(type.timeout, native);
});
