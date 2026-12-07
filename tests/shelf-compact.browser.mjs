import assert from "node:assert/strict";
import {createRequire} from "node:module";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright");
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try{
 for(const width of [360,390,768,1366]){
  for(const count of [1,3]){
   const page=await browser.newPage({viewport:{width,height:860}}),errors=[];
   page.on("pageerror",error=>errors.push(error.message));
   await page.goto("http://127.0.0.1:4213/tests/shelf-compact.browser.html?count="+count);
   await page.waitForFunction(()=>window.shelfFixture?.ready);
   assert.equal(await page.locator("#shelfResultCards article").count(),count);
   assert.equal(await page.locator("#consultaPrateleira table").count(),0);
   assert.equal(await page.locator(".shelf-compact-address strong").innerText(),"R02-RK13-L02-D");
   assert.equal(await page.locator(".shelf-compact-product-title strong").first().innerText(),"55472");
   assert.equal(await page.locator(".shelf-compact-product-meta").first().isVisible(),true);
   assert.equal(await page.locator(".shelf-compact-technical-grid").isVisible(),false);
   await page.locator(".shelf-compact-technical summary").click();
   assert.equal(await page.locator(".shelf-compact-technical-grid").isVisible(),true);
   await page.locator(".shelf-compact-technical summary").click();
   assert.equal(await page.locator(".shelf-compact-technical-grid").isVisible(),false);
   await page.locator("#shelfCameraButton").click();
   await page.locator("#shelfSearchButton").click();
   await page.locator('[data-shelf-sku="55472"]').click();
   assert.deepEqual(await page.evaluate(()=>window.shelfFixture.clicks),["camera","consultar","sku:55472"]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   assert.deepEqual(errors,[]);
   if(width===390&&count===1)await page.screenshot({path:"outputs/shelf-compact-mobile-390.png",fullPage:true});
   if(width===1366&&count===3)await page.screenshot({path:"outputs/shelf-compact-desktop-1366.png",fullPage:true});
   await page.close();console.log("PASS shelf compact "+width+"px "+count+" products");
  }
 }
}finally{await browser.close();}
