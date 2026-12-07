import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {shelfCompactAddressHtml,shelfCompactProductHtml} from "../src/shelf-compact-view.js";

test("address displayed once and technical details hidden by default",()=>{
 const html=shelfCompactAddressHtml({code:"R02-RK13-L02-D",rua:2,rack:13,linha:2,letra:"D"},1);
 assert.equal((html.match(/R02-RK13-L02-D/g)||[]).length,1);
 assert.match(html,/1 produto/);
 assert.match(html,/<details class="shelf-compact-technical">/);
 assert.match(html,/<summary>Detalhes do endereço<\/summary>/);
 assert.doesNotMatch(html,/\sopen(?:\s|>)/);
});
test("multiple products and no extra shelf code",()=>{
 const h=shelfCompactAddressHtml({code:"R03-RK14-L01-B",rua:3,rack:14,linha:1,letra:"B"},3);
 assert.match(h,/3 produtos/);
 const a=shelfCompactProductHtml({sku:"55472",productName:"SIAGE SHAMP SCALP REBALANCE 300ml",areaName:"Alto Giro"},"0");
 assert.match(a,/55472/);
 assert.match(a,/Alto Giro/);
 assert.match(a,/Saldo CAPTAÇÃO neste endereço/);
 assert.equal((a.match(/data-shelf-sku=/g)||[]).length,1);
 assert.doesNotMatch(a,/R03-RK14-L01-B/);
});
test("escape untrusted catalog content in rendered shelf card and location",()=>{
 const a=shelfCompactProductHtml({sku:'<img src=x onerror=alert(1)>',productName:'<script>oops</script>',areaName:'A" onclick="alert(1)'},"0");
 assert.doesNotMatch(a,/<script>|<img/);
 assert.match(a,/&lt;script&gt;/);
 assert.doesNotMatch(a,/onclick="/);
});
test("screen has one result presentation, retains camera and consult buttons",async()=>{
 const [page,script]=await Promise.all(["../index.html","../script.js"].map(p=>readFile(new URL(p,import.meta.url),"utf8")));
 const shelf=page.split('id="consultaPrateleira"')[1].split('id="etiquetas"')[0];
 assert.match(shelf,/id="shelfResultCards"/);
 assert.match(shelf,/id="shelfSummary"/);
 assert.match(shelf,/id="shelfCameraButton"/);
 assert.match(shelf,/id="shelfSearchButton"/);
 assert.doesNotMatch(shelf,/id="shelfResults"|<table>/);
 assert.match(script,/openShelfBarcodeScanner/);
 assert.match(script,/renderShelfSearch\(\)/);
 assert.match(script,/shelfCompactProductHtml/);
 assert.match(script,/shelfCompactAddressHtml/);
 assert.match(script,/\$\("shelfResultCards"\)\.addEventListener\("click", openShelfSkuFromResult\)/);
});
