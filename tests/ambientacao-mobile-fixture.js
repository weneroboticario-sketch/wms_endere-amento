import {mountAmbientacao} from "../src/ambientacao-view.js";
const demoUser={id:"fixture-admin",role:"ADMINISTRADOR"};
const demoClient={
 from(table){
  if(table!=="wms_ambientacao_plans")throw new Error("Unexpected table "+table);
  return {
   select(){return this;},eq(){return this;},order(){return this;},
   limit(){return Promise.resolve({data:[],error:null});}
  };
 }
};
window.ambientacaoFixture={ready:false};
window.ambientacaoFixture.view=mountAmbientacao(document.querySelector("#ambientacao"),{
 client:demoClient,getUser:()=>demoUser,getWarehouse:()=> "VDCG",isCurrent:()=>true
});
window.ambientacaoFixture.ready=true;
