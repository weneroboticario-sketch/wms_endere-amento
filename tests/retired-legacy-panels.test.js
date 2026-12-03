import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("../script.js", import.meta.url), "utf8");

test("retired receiving, WhatsApp and task-list views are not exposed", () => {
  assert.doesNotMatch(html, /data-transfer-tab="inboundReceiptsSection"/);
  assert.doesNotMatch(html, /data-transfer-tab="inboundHistorySection"/);
  assert.doesNotMatch(html, /id="inboundReceiptRoot"/);
  assert.doesNotMatch(html, /id="taskCenterRows"/);
  assert.doesNotMatch(html, />Lista de tarefas</i);
  assert.doesNotMatch(app, /renderWhatsAppAssistedReview/);
  assert.doesNotMatch(app, /mountInboundReceipts/);
});

test("current transfer and task-execution paths remain available", () => {
  for (const id of [
    "transferPanelSection",
    "newTransferSection",
    "myTransfersSection",
    "finalizedTransfersSection",
    "transferWorkSection",
    "taskCenterCreateForm",
    "taskCenterCreateResponsibleInput"
  ]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(app, /function renderMyTransfers\(/);
  assert.match(app, /function renderFinalizedTransfers\(/);
  assert.match(app, /function renderOperatorTasksAlert\(/);
  assert.match(app, /async function loadTaskCenterData\(/);
});
