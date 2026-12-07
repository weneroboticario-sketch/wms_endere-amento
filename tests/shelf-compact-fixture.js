import {installHtmlSecurity} from "../src/utils.js";
import {shelfCompactAddressHtml,shelfCompactProductHtml} from "../src/shelf-compact-view.js";
installHtmlSecurity();
const source=await (await fetch("/index.html")).text();
const doc=new DOMParser().parseFromString(source,"text/html");
const shelf=doc.querySelector("#consultaPrateleira");
const root=document.querySelector("main.content");
root.prepend(shelf);
shelf.hidden=false;shelf.classList.add("active");
const params=new URL(window.location.href).searchParams;
const count=Number(params.get("count")||1);
const summary=shelf.querySelector("#shelfSummary"),cards=shelf.querySelector("#shelfResultCards");
summary.innerHTML=shelfCompactAddressHtml({code:"R02-RK13-L02-D",rua:2,rack:13,linha:2,letra:"D"},count);
cards.innerHTML=Array.from({length:count},(_,i)=>shelfCompactProductHtml({
 sku:String(55472+i),productName:"SIAGE SHAMP SCALP REBALANCE 300ml",areaName:"Alto Giro"
},i===0?"0":"8")).join("");
const clicks=[];
shelf.querySelector("#shelfCameraButton").addEventListener("click",()=>clicks.push("camera"));
shelf.querySelector("#shelfSearchButton").addEventListener("click",()=>clicks.push("consultar"));
cards.addEventListener("click",e=>{const b=e.target.closest("[data-shelf-sku]");if(b)clicks.push("sku:"+b.dataset.shelfSku);});
window.shelfFixture={ready:true,clicks};
