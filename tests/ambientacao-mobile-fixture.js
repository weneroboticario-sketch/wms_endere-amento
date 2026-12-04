import {mountAmbientacao} from "../src/ambientacao-view.js";
const demoUser={id:"fixture-admin",role:"ADMINISTRADOR"};
const restore=new window.URLSearchParams(window.location.search).has("resume");
const plan={
 id:"00000000-0000-4000-8000-000000000001",title:"Ciclo C17/26 — VDCG",
 warehouse_code:"VDCG",cycle_code:"C17/26",revision:3,status:"EM_ANDAMENTO",
 updated_at:"2026-12-04T12:00:00Z",
 sources:[{arquivo:"ERGB_40M_CUIDADOS-BOT_C17-26_G.pdf",guia:"Cuidados BOT",versao:"C17/26",cenario:"PADRAO"}],
 rows:[{id:"Cuidados BOT|PADRAO|M1|P1|1|86888",sku:"86888",descricao:"Produto do ciclo",
 guia:"Cuidados BOT",ciclo:"C17/26",cenario:"PADRAO",modulo:"M1",prateleira:"P1",
 posicao:"1",capacidade:12,exposto:4,faltante:8,captacao:10,loja:2,retirada:8,
 mudanca:"NOVO",status:"PENDENTE",responsabilidade:"",eventos:[],events:[],
 separado:0,organizado:0,conferido:0,evidence:[],exceptionReason:"",excecao:null}]
};
const demoClient={
 from(table){
  if(table!=="wms_ambientacao_plans")throw new Error("Unexpected table "+table);
  return {
   select(){return this;},eq(){return this;},order(){return this;},in(){return this;},
   limit(){return Promise.resolve({data:restore?[{id:plan.id,title:plan.title,status:plan.status,revision:plan.revision,updated_at:plan.updated_at}]:[],error:null});},
   maybeSingle(){return Promise.resolve({data:restore?plan:null,error:null});},
   single(){return Promise.resolve({data:plan,error:null});}
  };
 }
};
window.ambientacaoFixture={ready:false};
window.ambientacaoFixture.view=mountAmbientacao(document.querySelector("#ambientacao"),{
 client:demoClient,getUser:()=>demoUser,getWarehouse:()=> "VDCG",isCurrent:()=>true
});
window.ambientacaoFixture.ready=true;
