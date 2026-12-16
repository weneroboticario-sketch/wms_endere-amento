import assert from "node:assert/strict";
import test from "node:test";
import { retryLoginLookup } from "../src/auth.js";

const transient = (error, status) => status === 504 || error.name === "TimeoutError";
const wait = async () => {};

test("login lookup recovers from a gateway timeout with one retry", async () => {
  const responses = [{ status: 504, error: new Error("gateway") }, { data: "test@example.invalid" }];
  assert.deepEqual(await retryLoginLookup(async () => responses.shift(), transient, wait), {
    data: "test@example.invalid"
  });
  assert.equal(responses.length, 0);
});

test("persistent timeout stops after two attempts", async () => {
  let attempts = 0;
  const timeout = new Error("expired");
  timeout.name = "TimeoutError";
  await assert.rejects(retryLoginLookup(async () => {
    attempts += 1;
    throw timeout;
  }, transient, wait), { name: "TimeoutError" });
  assert.equal(attempts, 2);
});

test("permission failures are returned without retry", async () => {
  let attempts = 0;
  const denied = { status: 403, error: new Error("denied") };
  assert.equal(await retryLoginLookup(async () => {
    attempts += 1;
    return denied;
  }, transient, wait), denied);
  assert.equal(attempts, 1);
});
