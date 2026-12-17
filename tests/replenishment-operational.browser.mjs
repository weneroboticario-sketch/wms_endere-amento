import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  for (const width of [360, 390, 1366]) {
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
      main.innerHTML = replenishmentOperationalTable(route, {
        rowHtml: ({ item }) => `<tr data-id="${item.id}"><td><input type="checkbox" aria-label="Selecionar ${item.id}"></td><th>${item.codigoMaterial}</th><td>Produto</td><td>R01-RK01-L01-A</td><td>4</td><td>0</td><td>4</td><td>—</td><td>Na fila</td><td><details><summary>Ações</summary><button>Testar</button></details></td></tr>`,
        streetAction: () => ""
      });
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
        viewportOverflow: document.documentElement.scrollWidth > window.innerWidth };
    });
    assert.equal(result.rows, 2);
    assert.equal(result.groups, 1);
    assert.equal(result.viewportOverflow, false);
    assert.equal(result.horizontal, width < 940);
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
  console.log("Fila compacta e IndexedDB verificados em 360, 390 e 1366 px.");
} finally {
  await browser.close();
}
