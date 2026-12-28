import assert from "node:assert/strict";
import test from "node:test";
import {createPackingScanQueue} from "../src/packing-scan-queue.js";

test("fast repeated scans run once each, in arrival order", async () => {
  const queue = createPackingScanQueue();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  let total = 0;
  const first = queue.enqueue(async () => { await wait; total++; return true; }, assert.fail);
  const second = queue.enqueue(async () => { assert.equal(total, 1); total++; return true; }, assert.fail);
  assert.equal(queue.pending(), 2);
  release();
  assert.deepEqual(await Promise.all([first, second]), [true, true]);
  assert.equal(total, 2);
  assert.equal(queue.pending(), 0);
});

test("an unconfirmed write stops queued scans and a later scan starts a fresh batch", async () => {
  const queue = createPackingScanQueue();
  let discarded = 0;
  const a = queue.enqueue(async () => false, assert.fail);
  const b = queue.enqueue(assert.fail, () => { discarded++; });
  assert.deepEqual(await Promise.all([a, b]), [false, false]);
  assert.equal(discarded, 1);
  assert.equal(await queue.enqueue(async () => true, assert.fail), true);
});
