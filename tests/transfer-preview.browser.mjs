import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  for (const width of [360, 390, 768, 1366]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    for (const count of [1, 24, 50, 100]) {
      try {
        await page.goto("http://127.0.0.1:4213/tests/transfer-preview-visual.html?count=" + count);
        await page.locator("body[data-ready=true]").waitFor();
        const layout = await page.locator(".transfer-preview-table").evaluate(table => {
          const [first, next] = table.tBodies[0].rows;
          const wrapper = table.parentElement;
          const numeric = [...first.querySelectorAll(".transfer-preview-number")];
          return {
            rows: table.tBodies[0].rows.length,
            columns: first.cells.length,
            numbers: numeric.map(cell => cell.textContent.trim()),
            aligned: numeric.every(cell => window.getComputedStyle(cell).textAlign === "right"),
            overflow: document.documentElement.scrollWidth > window.innerWidth,
            scrollable: wrapper.scrollWidth > wrapper.clientWidth,
            visibleWidth: wrapper.clientWidth,
            ordinaryHeight: (next || first).getBoundingClientRect().height,
            firstHeight: first.getBoundingClientRect().height,
            ellipsis: window.getComputedStyle(first.querySelector(".transfer-preview-description span")).textOverflow,
            rowDates: table.querySelectorAll(".stock-import-chip").length,
            headerDates: document.querySelectorAll("#transferPreviewImportSummary .stock-import-chip").length
          };
        });
        assert.equal(layout.rows, count);
        assert.equal(layout.columns, 10);
        assert.deepEqual(layout.numbers, ["25 UN", "20", "12", "13", "12"]);
        assert.ok(layout.aligned);
        assert.equal(layout.overflow, false);
        assert.equal(layout.ellipsis, "ellipsis");
        assert.ok(layout.ordinaryHeight <= 44);
        assert.ok(layout.firstHeight <= 44);
        assert.equal(layout.rowDates, 1);
        assert.equal(layout.headerDates, 2);
        if (width <= 390) assert.equal(layout.scrollable, true);
        if (width === 1366) assert.ok(layout.visibleWidth > 1050);
      } catch (error) {
        await page.screenshot({ path: `outputs/transfer-preview-${width}-${count}.png` });
        throw error;
      }
    }
    await page.close();
  }
  console.log("Transfer preview verified for 1, 24, 50 and 100 SKUs at 360, 390, 768 and 1366 px.");
} finally {
  await browser.close();
}
