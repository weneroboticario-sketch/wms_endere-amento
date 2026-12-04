import {mountAmbientacao} from "../src/ambientacao-view.js";
const demoUser={id:"fixture-admin",role:"ADMINISTRADOR"};
const params=new window.URLSearchParams(window.location.search);
const restore=params.has("resume");
const buttonMode=params.has("buttons");
let mockPlan=null;
let stockQueries=0,updates=0,creates=0;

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
const demoClient=buttonMode?{
 from(table){
  if(table==="wms_stock_positions"){
   let source="";
   return {
    select(){return this;},eq(k,v){if(k==="source_type")source=v;return this;},in(){return this;},
    limit(){
     stockQueries++;
     return Promise.resolve({data:source==="CAPTACAO"?[
      {codigo_material:"05009",source_type:"CAPTACAO",total_disponivel:10,total_fisico:10},
      {codigo_material:"97365",source_type:"CAPTACAO",total_disponivel:10,total_fisico:10}
     ]:[{codigo_material:"05009",source_type:"LOJA",total_disponivel:2,total_fisico:2}],error:null});
    }
   };
  }
  if(table!=="wms_ambientacao_plans")throw new Error("Unexpected table "+table);
  const state={payload:null,isCreate:false,isUpdate:false};
  return {
   select(){return this;},eq(){return this;},in(){return this;},order(){return this;},
   insert(payload){state.payload=payload;state.isCreate=true;return this;},
   update(payload){state.payload=payload;state.isUpdate=true;return this;},
   limit(){return Promise.resolve({data:mockPlan?[{
    id:mockPlan.id,title:mockPlan.title,status:mockPlan.status,revision:mockPlan.revision,
    updated_at:mockPlan.updated_at
   }]:[],error:null});},
   single(){
    if(state.isCreate){
     creates++;mockPlan={...state.payload,id:"00000000-0000-4000-8000-000000000002",
      revision:0,updated_at:new Date().toISOString()};
     return Promise.resolve({data:mockPlan,error:null});
    }
    return Promise.resolve({data:mockPlan,error:null});
   },
   maybeSingle(){
    if(state.isUpdate){
     updates++;mockPlan={...mockPlan,...state.payload,updated_at:new Date().toISOString()};
    }
    return Promise.resolve({data:mockPlan,error:null});
   }
  };
 }
}:{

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
window.ambientacaoFixture={ready:false,getState:()=>({mockPlan,stockQueries,updates,creates})};
window.ambientacaoFixture.view=mountAmbientacao(document.querySelector("#ambientacao"),{
 client:demoClient,getUser:()=>demoUser,getWarehouse:()=> "VDCG",isCurrent:()=>true
});
window.ambientacaoFixture.ready=true;
