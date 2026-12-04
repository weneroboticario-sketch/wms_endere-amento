import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {normalizeGuide,parseGuideFile,compareGuides,createAmbientacaoPlan,aggregateStockPositions} from "../src/ambientacao-domain.js";
const guide=items=>({nome:"Cabelos BOT",versao:"C17/26",cenario:"INFANTIL_A",itens:items});
const item=(sku,posicao="A",capacidade=12,exposto=4)=>({sku,descricao:"Produto",modulo:"M1",prateleira:"P1",posicao,capacidade,exposto});
test("comparison handles unchanged, capacity changes, moved, included and removed rows",()=>{
 const old=guide([item("12345"),item("22222","B"),item("33333","C")]);
 const now={...guide([item("12345"),item("22222","D"),item("44444","E"),item("33333","C",15)]),versao:"C18/26"};
 const result=compareGuides(old,now);
 assert.deepEqual(result.map(x=>[x.sku,x.mudanca]),[["12345","MANTER"],["22222","MOVER"],["44444","INCLUIR"],["33333","CAPACIDADE"],["22222","RETIRAR"]]);
});
test("calculate only required CAPTAÇÃO quantity; missing stock is never guessed",()=>{
 const rows=createAmbientacaoPlan(guide([item("12345"),item("22222","B")]),null,{"12345":{captacao:5,loja:25}});
 assert.deepEqual(rows.map(x=>[x.faltante,x.retirada,x.excecao]),[[8,5,"SALDO_INSUFICIENTE"],[8,null,"SALDO_NAO_CONFERIDO"]]);
 assert.equal(rows[0].loja,25);
});
test("guard against malformed guides, duplicate positions and kits without composition",()=>{
 assert.throws(()=>normalizeGuide(guide([item("12345"),item("12345")])),/repetido/);
 assert.throws(()=>normalizeGuide(guide([{...item("12345"),tipo:"COMBO"}])),/composição/);
 assert.throws(()=>normalizeGuide(guide([{...item("12345"),capacidade:-2}])),/inteiro/);
 assert.throws(()=>normalizeGuide(guide([{...item("12345"),sku:"ABC"}])),/SKU inválido/);
});
test("CSV quoted fields, leading zero SKU and distinct versions are preserved",()=>{
 const csv='nome;versao;cenario;sku;descricao;modulo;prateleira;posicao;capacidade;exposto\nCabelos;C17/26;INFANTIL_A;01234;"Creme; Infantil";M1;P1;A;12;4';
 const result=parseGuideFile(csv,"guia.csv");assert.equal(result.itens[0].sku,"01234");assert.equal(result.itens[0].descricao,"Creme; Infantil");
 assert.throws(()=>parseGuideFile(csv.replace("C17/26;INFANTIL_A;01234","C17/26;INFANTIL_A;01234")+"\nCabelos;C18/26;INFANTIL_A;01235;Outro;M1;P1;B;4;0","guia.csv"),/mistura/);
});
test("CAPTAÇÃO and LOJA are aggregated separately",()=>{
 const balances=aggregateStockPositions([{codigo_material:"01234",source_type:"CAPTACAO",total_disponivel:7},{codigo_material:"01234",source_type:"CAPTACAO",total_disponivel:3},{codigo_material:"01234",source_type:"LOJA",total_fisico:5}]);
 assert.deepEqual(balances["01234"],{captacao:10,loja:5});
});
test("integration keeps ambientação independent from transfer/replenishment writes",async()=>{
 const [src,html,view]=await Promise.all(["../script.js","../index.html","../src/ambientacao-view.js"].map(p=>readFile(new URL(p,import.meta.url),"utf8")));
 assert.match(src,/screenId === "ambientacao"/);assert.match(html,/id="ambientacao"/);
 assert.match(view,/\.eq\("active",true\)/);assert.doesNotMatch(view,/\.insert\(|\.upsert\(|\.update\(|\.delete\(|\.rpc\(/);
});

test("empty physical quantity stays unverified rather than becoming zero",()=>{
 const current=guide([{...item("12345"),exposto:""}]);
 const result=createAmbientacaoPlan(current,null,{"12345":{captacao:30,loja:5}});
 assert.equal(result[0].exposto,null);
 assert.equal(result[0].faltante,null);
 assert.equal(result[0].retirada,null);
 assert.equal(result[0].excecao,"EXPOSICAO_NAO_CONFERIDA");
 assert.throws(()=>normalizeGuide(guide([{...item("12345"),capacidade:""}])),/capacidade|Capacidade/);
});

test("Frentes Empilhar Fundo derive an explicitly reviewable capacity from a structured guide",()=>{
 const row={sku:"89642",descricao:"EUD EDP ABSOLU 75ml",modulo:"GONDOLA 1",prateleira:"PONTA A",posicao:"1",frentes:3,empilhar:1,fundo:7,exposto:""};
 const parsed=normalizeGuide(guide([row])).itens[0];
 assert.equal(parsed.capacidade,21);
 assert.equal(parsed.capacidadeOrigem,"DIMENSOES");
 assert.equal(parsed.exposto,null);
 assert.throws(()=>normalizeGuide(guide([{...row,capacidade:22}])),/divergentes/);
 const csv="nome;versao;cenario;sku;descricao;modulo;prateleira;posicao;frentes;empilhar;fundo;exposto\\nCabelos;C17/26;INFANTIL_A;89642;EUD EDP ABSOLU 75ml;GONDOLA 1;PONTA A;1;3;1;7;";
 assert.equal(parseGuideFile(csv,"guia.csv").itens[0].capacidade,21);
});
test("never compare unrelated guide categories or infant scenarios",()=>{
 assert.throws(()=>compareGuides(guide([item("12345")]),{...guide([item("12345")]),cenario:"INFANTIL_B"}),/cenários/);
});
