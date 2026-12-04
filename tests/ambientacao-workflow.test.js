import test from "node:test";
import assert from "node:assert/strict";
import {combineAmbientacaoGuides,applyAmbientacaoAction,actionAllowed,ambientacaoMetrics,exportAmbientacaoCsv,refreshAmbientacaoBalances} from "../src/ambientacao-workflow.js";
import {acceptedAmbientacaoFile,safeZipEntry} from "../src/ambientacao-imports.js";
const item=(sku,prateleira="1/1",exposto=0)=>({sku,descricao:"Produto "+sku,modulo:"M1",prateleira,posicao:"1",capacidade:10,exposto});
const guide=(nome,versao,items,cenario="PADRAO")=>({nome,versao,cenario,itens:items});
const current=[
 {guide:guide("Cabelos","C17/26",[item("05009"),item("52741B","2/1",2)])},
 {guide:guide("Gôndola Eudora","C17/26",[item("97365","MEIO A/1",3)])}
];
test("multiple independent guides combine without mixing categories, preserve zero-leading and alpha SKUs",()=>{
 const rows=combineAmbientacaoGuides(current,[],{"05009":{captacao:20,loja:3},"52741B":{captacao:3,loja:2},"97365":{captacao:30,loja:1}});
 assert.equal(rows.length,3);
 assert.ok(rows.some(r=>r.sku==="05009"));
 assert.ok(rows.some(r=>r.sku==="52741B"));
 assert.equal(rows.find(r=>r.sku==="52741B").excecao,"SALDO_INSUFICIENTE");
 const metrics=ambientacaoMetrics(rows);assert.equal(metrics.total,3);assert.equal(metrics.approved,0);
 assert.match(exportAmbientacaoCsv(rows),/05009/);
});
test("independent versions compare without merging unrelated PDF guides",()=>{
 const previous=[{guide:guide("Cabelos","C16/26",[item("05009"),item("77000","3/1")])}];
 const next=combineAmbientacaoGuides(current,previous,{});
 assert.ok(next.some(r=>r.sku==="77000"&&r.mudanca==="RETIRAR"));
 assert.ok(next.some(r=>r.guia==="Gôndola Eudora"&&r.mudanca==="NOVO"));
});
test("separation requires matching scan and valid stock, and is idempotent",()=>{
 const row=combineAmbientacaoGuides([{guide:guide("Cabelos","C17/26",[item("05009")])}],[],{"05009":{captacao:20,loja:2}})[0];
 const args={userId:"a",role:"OPERADOR",operationId:"op-1",scan:"05009",amount:10};
 assert.throws(()=>applyAmbientacaoAction(row,"SEPARAR",{...args,scan:"05008"}),/Bipagem/);
 const done=applyAmbientacaoAction(row,"SEPARAR",args);
 assert.equal(done.status,"SEPARADO");assert.equal(done.separado,10);
 assert.equal(applyAmbientacaoAction(done,"SEPARAR",args),done);
 assert.throws(()=>applyAmbientacaoAction(done,"SEPARAR",{...args,operationId:"op-2"}),/etapa/);
});
test("store role and leadership approval follow explicit stages",()=>{
 const row=combineAmbientacaoGuides([{guide:guide("Cabelos","C17/26",[item("05009")])}],[],{"05009":{captacao:20,loja:0}})[0];
 const basic={userId:"operator",role:"OPERADOR",operationId:"1",scan:"05009",amount:10};
 let state=applyAmbientacaoAction(row,"SEPARAR",basic);
 assert.equal(actionAllowed(state,"ORGANIZAR","ATENDENTE"),true);
 state=applyAmbientacaoAction(state,"ORGANIZAR",{...basic,operationId:"2",role:"ATENDENTE",position:"1/1"});
 state=applyAmbientacaoAction(state,"CONFERIR",{...basic,operationId:"3"});
 assert.throws(()=>applyAmbientacaoAction(state,"APROVAR",{...basic,operationId:"4",role:"ATENDENTE"}),/não autorizada/);
 state=applyAmbientacaoAction(state,"APROVAR",{...basic,operationId:"4",role:"SUPERVISOR"});
 assert.equal(state.status,"APROVADO");assert.equal(ambientacaoMetrics([state]).percent,100);
});
test("remove old display and note exceptions without inventing system transfers",()=>{
 const previous=[{guide:guide("Cabelos","C16/26",[item("94000")])}];
 const current=[{guide:guide("Cabelos","C17/26",[item("05009")])}];
 const row=combineAmbientacaoGuides(current,previous,{}).find(r=>r.sku==="94000");
 const x=applyAmbientacaoAction(row,"REMOVER",{role:"ATENDENTE",operationId:"rem",userId:"a",scan:"94000",position:"1/1",amount:2});
 assert.equal(x.status,"CONFERIDO");
 const y=applyAmbientacaoAction(x,"APROVAR",{role:"SUPERVISOR",operationId:"ok",userId:"b"});
 assert.equal(y.status,"APROVADO");
});
test("ZIP entry rules reject traversal, huge files, unsupported extensions",()=>{
 assert.ok(acceptedAmbientacaoFile("arquivo.pdf"));
 assert.ok(acceptedAmbientacaoFile("outro.json"));
 assert.equal(acceptedAmbientacaoFile("../segredo.pdf"),false);
 assert.equal(safeZipEntry({name:"planogramas/cabelos.pdf",originalSize:1000,compression:8}),true);
 assert.equal(safeZipEntry({name:"../../secret.pdf",originalSize:1000,compression:8}),false);
 assert.equal(safeZipEntry({name:"bomb.pdf",originalSize:999999999,compression:8}),false);
});

test("confirmed excess and combos require manual review, not automatic pickup",()=>{
 const raw=guide("Eudora","C17/26",[
  {...item("97365","PONTA A/1",15),descricao:"COMB EUDORA GOLDEN"},
  item("05009","PONTA A/2",14)
 ]);
 const result=combineAmbientacaoGuides([{guide:raw}],[],{"97365":{captacao:50,loja:0},"05009":{captacao:50,loja:0}});
 assert.equal(result.find(x=>x.sku==="97365").excecao,"COMBO_SEM_COMPOSICAO");
 assert.equal(result.find(x=>x.sku==="05009").excecao,"EXCESSO_CONFIRMADO");
 const user={role:"OPERADOR",userId:"o",operationId:"scan",scan:"97365",amount:1};
 assert.throws(()=>applyAmbientacaoAction(result.find(x=>x.sku==="97365"),"SEPARAR",user),/saldo|exposição/);
});


test("shared SKU CAPTAÇÃO balance is allocated only once across distinct PDF positions",()=>{
 const options=[{guide:guide("Cuidados","C17/26",[
  item("86888","PRATELEIRA 1/1",0),
  {...item("86888","PRATELEIRA 1/1",0),posicao:"2"}
 ])}];
 const rows=combineAmbientacaoGuides(options,[],{"86888":{captacao:12,loja:0}});
 assert.equal(rows.length,2);
 assert.equal(rows.reduce((a,r)=>a+(r.retirada||0),0),12);
 assert.ok(rows.some(r=>r.excecao==="SALDO_COMPARTILHADO_INSUFICIENTE"));
});

test("awaiting physical exposure or stock lookup does not inflate operational exceptions",()=>{
 const rows=[
  {status:"PENDENTE",excecao:"EXPOSICAO_NAO_CONFERIDA"},
  {status:"PENDENTE",excecao:"SALDO_NAO_CONFERIDO"},
  {status:"PENDENTE",excecao:"SALDO_INSUFICIENTE"},
  {status:"EXCECAO",excecao:null},
  {status:"APROVADO",excecao:null}
 ];
 const m=ambientacaoMetrics(rows);
 assert.equal(m.total,5);
 assert.equal(m.exceptions,2);
 assert.equal(m.pending,3);
});

test("saved cycle stock refresh allocates one SKU across positions without duplicating availability",()=>{
 const row={sku:"86888",capacidade:12,exposto:0,status:"PENDENTE",mudanca:"NOVO",captacao:null,loja:null};
 const rows=[{...row,id:"one",posicao:"1"},{...row,id:"two",posicao:"2"}];
 const updated=refreshAmbientacaoBalances(rows,{"86888":{captacao:15,loja:4}});
 assert.deepEqual(updated.map(x=>x.retirada),[12,3]);
 assert.equal(updated[0].loja,4);
 assert.equal(updated[1].excecao,"SALDO_COMPARTILHADO_INSUFICIENTE");
 const afterEdit=refreshAmbientacaoBalances([{...updated[0],exposto:2},updated[1]],{});
 assert.equal(afterEdit[0].captacao,15,"saved stock stays available after a physical count edit");
 assert.equal(afterEdit[0].retirada,10);
 assert.equal(afterEdit[1].retirada,5);
});
test("approved work cannot have its stock/status overwritten during a refresh",()=>{
 const previous={sku:"86888",status:"APROVADO",captacao:6,retirada:2,events:[{action:"APROVAR"}]};
 const result=refreshAmbientacaoBalances([previous],{"86888":{captacao:20,loja:1}});
 assert.deepEqual(result,[previous]);
});
