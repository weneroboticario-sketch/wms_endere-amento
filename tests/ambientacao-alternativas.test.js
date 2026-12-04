import test from "node:test";
import assert from "node:assert/strict";
import {suggestAmbientacaoAlternatives} from "../src/ambientacao-alternativas.js";
test("same SKU in another placement appears as identical reference, not a replacement",()=>{
 const a={id:"a",guia:"Cuidados",sku:"86888",descricao:"HIDRATANTE CORPORAL 400ML",status:"PENDENTE"};
 const b={...a,id:"b",prateleira:"P2",posicao:"2",captacao:5};
 const c={...a,id:"c",sku:"86890",descricao:"HIDRATANTE CORPORAL 400ML",captacao:3};
 const items=suggestAmbientacaoAlternatives(a,[a,b,c]);
 assert.equal(items[0].tipo,"MESMO_SKU_OUTRA_POSICAO");
 assert.ok(items.some(x=>x.tipo==="CANDIDATO_SIMILAR_NAO_VALIDADO"));
});
test("candidates never invent substitute products without a known row",()=>{
 const r={id:"a",sku:"86888",guia:"Cuidados",descricao:"Produto inédito"};
 assert.deepEqual(suggestAmbientacaoAlternatives(r,[]),[]);
});
