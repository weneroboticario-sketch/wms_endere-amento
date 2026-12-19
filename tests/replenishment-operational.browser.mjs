import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  for (const width of [320, 360, 390, 430, 768, 1366]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const url = "http://127.0.0.1:4213/tests/transfer-preview-visual.html";
    await page.goto(url);
    await page.locator("body[data-ready=true]").waitFor();
    const result = await page.evaluate(async () => {
      const { replenishmentOperationalTable } = await import("/src/replenishment-operational-table.js");
      const { createReplenishmentOutbox, replenishmentOutboxScope } = await import("/src/replenishment-outbox.js");
      const address = { rua: "1", code: "R01-RK01-L01-A" };
      const route = ["p1", "p2"].map(id => ({ item: { id, codigoMaterial: "87064" }, priority: 1, address }));
      const main = document.querySelector("main");
      main.id = "reposicao";
      main.style.padding = "12px";
      document.documentElement.classList.add("wms-mobile-v1");
      main.classList.add("mobile-module");
      await import("/src/wms-mobile.css");
      main.innerHTML = '<section class="panel replenishment-queue-panel"><div id="replenishmentList" class="replenishment-list">' + replenishmentOperationalTable(route, {
        rowHtml: ({ item }) => `<tr data-id="${item.id}" data-replenishment-id="${item.id}"><td><input type="checkbox" aria-label="Selecionar ${item.id}" data-replenishment-batch-select value="${item.id}"></td><th scope="row">${item.codigoMaterial}</th><td class="replenishment-table-description"><span>CLASH EXTREME DESODORANTE COLÔNIA COM DESCRIÇÃO LONGA 100ml</span></td><td>R01-RK01-L01-A</td><td class="replenishment-table-number">12</td><td class="replenishment-table-number">4</td><td class="replenishment-table-number">8</td><td>Responsável com nome comprido</td><td><span class="status-badge pending">Em atendimento</span></td><td><details class="replenishment-table-actions"><summary>Ações</summary><button>Testar atendimento individual</button></details></td></tr>`,
        streetAction: () => '<button class="secondary-button" type="button">Selecionar elegíveis da rua</button>'
      }) + "</div></section>";
      const box = main.querySelector(".replenishment-table-scroll");
      const outbox = createReplenishmentOutbox(window.indexedDB);
      const scope = replenishmentOutboxScope("operator", "VDCG");
      await Promise.all([
        outbox.put(scope, { id: "a", data: { codigoMaterial: "87064" } }),
        outbox.put(scope, { id: "b", data: { codigoMaterial: "96398" } })
      ]);
      return { rows: main.querySelectorAll("[data-id]").length,
        groups: main.querySelectorAll(".replenishment-sku-heading").length,
        horizontal: box.scrollWidth > box.clientWidth,
        viewportOverflow: document.documentElement.scrollWidth > window.innerWidth,
        cellsVisible: [...main.querySelectorAll("[data-id] > :is(td,th)")].every(cell => cell.getBoundingClientRect().right <= box.getBoundingClientRect().right + 1),
        quantities: [...main.querySelectorAll("[data-id=p1] .replenishment-table-number")].map(cell => ({ text: cell.textContent, label: window.getComputedStyle(cell, "::before").content })),
        descriptionVisible: (() => { const span = main.querySelector(".replenishment-table-description > span"); return span.scrollWidth <= span.clientWidth + 1 && window.getComputedStyle(span).whiteSpace === "normal"; })(),
        desktopTable: window.getComputedStyle(main.querySelector(".replenishment-operational-table")).display === "table" };
    });
    assert.equal(result.rows, 2);
    assert.equal(result.groups, 1);
    assert.equal(result.viewportOverflow, false);
    if (width <= 940) {
      assert.equal(result.horizontal, false);
      assert.equal(result.cellsVisible, true);
    }
    assert.deepEqual(result.quantities.map(q => q.text), ["12", "4", "8"]);
    if (width <= 940) {
      assert.equal(result.descriptionVisible, true);
      assert.deepEqual(result.quantities.map(q => q.label.replaceAll('"', "")), ["Solicitada", "Atendida", "Pendente"]);
      assert.equal(result.desktopTable, false);
    } else assert.equal(result.desktopTable, true);
    await page.locator("[data-id=p1] summary").click();
    await page.getByRole("button", { name: "Testar atendimento individual" }).click();
    assert.equal(await page.locator("[data-id=p1] details").evaluate(node => node.open), true);
    if (width <= 940) assert.equal(await page.locator(".replenishment-table-scroll").evaluate(node => node.scrollWidth > node.clientWidth), false);
    await page.locator("[data-id=p1] summary").click();
    await page.getByRole("checkbox", { name: "Selecionar p2" }).check();
    assert.equal(await page.getByRole("checkbox", { name: "Selecionar p1" }).isChecked(), false);
    await page.reload();
    const lengths = await page.evaluate(async () => {
      const { createReplenishmentOutbox, replenishmentOutboxScope } = await import("/src/replenishment-outbox.js");
      const outbox = createReplenishmentOutbox(window.indexedDB);
      return Promise.all([
        outbox.list(replenishmentOutboxScope("operator", "VDCG")),
        outbox.list(replenishmentOutboxScope("operator", "VDAR")),
        outbox.list(replenishmentOutboxScope("other", "VDCG"))
      ]).then(results => results.map(rows => rows.length));
    });
    assert.deepEqual(lengths, [2, 0, 0]);
    await page.close();
  }
  console.log("Fila responsiva, quantidades visíveis, ações e IndexedDB verificados em 320, 360, 390, 430, 768 e 1366 px.");
} finally {
  await browser.close();
}
