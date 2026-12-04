import {normalizeGuide,parseGuideFile,createAmbientacaoPlan,aggregateStockPositions} from "./ambientacao-domain.js";
import {escapeHtml} from "./utils.js";
import "./ambientacao.css";

// Planning-only workflow: never upsert stock, create replenishment, or mark physical work completed.
const esc=escapeHtml;
const format=n=>n==null?"A conferir":Number(n).toLocaleString("pt-BR");
async function loadStock(client,warehouse,items){
  if(!client||!warehouse)throw new Error("Conexão ou estoque não disponível.");
  const codes=[...new Set(items.filter(x=>x.mudanca!=="RETIRAR").map(x=>x.sku))];
  const entries=[];
  for(let i=0;i<codes.length;i+=35){
    const group=codes.slice(i,i+35);
    for(const source of ["CAPTACAO","LOJA"]){
      // Hard limit avoids silently reading an unbounded history.
      const {data,error}=await client.from("wms_stock_positions")
        .select("codigo_material,source_type,total_disponivel,total_fisico")
        .eq("warehouse_code",warehouse).eq("source_type",source).eq("active",true)
        .eq("archived",false).in("codigo_material",group).limit(1001);
      if(error)throw error;
      if((data||[]).length>=1001)throw new Error("Muitos registros ativos para a consulta. Reduza o lote ou revise o endereçamento.");
      entries.push(...(data||[]));
    }
  }
  const aggregated=aggregateStockPositions(entries);
  for(const code of codes) {
    const existing=aggregated[code]||{};
    // Missing rows are zero, not a fabricated quantity. This is a completed live query.
    aggregated[code]={captacao:existing.captacao||0,loja:existing.loja||0};
  }
  return aggregated;
}
function rowHtml(x){
 const label={NOVO:"Novo",INCLUIR:"Incluir",MOVER:"Mudar posição",MANTER:"Manter",CAPACIDADE:"Alterar capacidade",RETIRAR:"Retirar"}[x.mudanca]||x.mudanca;
 const status=x.excecao==="EXPOSICAO_NAO_CONFERIDA"?"Conferir exposição":x.excecao==="SALDO_INSUFICIENTE"?"Estoque insuficiente":x.excecao?"Saldo a conferir":"Conferir fisicamente";
 return '<tr><td><strong>'+esc(x.sku)+'</strong><small>'+esc(x.descricao||"Sem descrição")+'</small></td>'
 +'<td>'+esc(x.modulo)+' / '+esc(x.prateleira)+' / '+esc(x.posicao)+'</td>'
 +'<td>'+esc(label)+'</td><td>'+format(x.capacidade)+(x.capacidadeOrigem==='DIMENSOES'?' <small>Frentes × Empilhar × Fundo; conferir</small>':'')+'</td><td>'+format(x.exposto)+'</td>'
 +'<td>'+format(x.faltante)+'</td><td>'+format(x.captacao)+'</td><td>'+format(x.loja)+'</td>'
 +'<td>'+format(x.retirada)+'</td><td>'+esc(status)+'</td></tr>';
}
export function mountAmbientacao(root,{client,getUser,getWarehouse,isCurrent}){
 if(root.dataset.ambientacaoMounted==="true")return root._ambientacaoController;
 root.dataset.ambientacaoMounted="true";
 let owner=getUser()?.id;
 let current=null,previous=null,balances={},warehouseLoaded=null;
 root.innerHTML=`
 <div class="page-title"><div><p class="eyebrow">Operação CAPTAÇÃO → LOJA</p><h2>Ambientação Inteligente</h2></div></div>
 <div class="ambientacao-root">
 <section class="panel ambientacao-panel">
  <h3>1. Importar e conferir guias</h3>
  <p>Planejamento em modo de conferência. Nenhum saldo, tarefa ou transferência é alterado.</p>
  <div class="ambientacao-controls">
   <label>Guia anterior (opcional)<input type="file" data-ambientacao="previous" accept=".json,.csv"></label>
   <label>Guia novo<input type="file" data-ambientacao="current" accept=".json,.csv"></label>
   <button type="button" class="primary-button" data-ambientacao="stock" disabled>Consultar saldos atuais</button>
  </div>
  <p class="ambientacao-note">CSV: nome;versao;cenario;sku;descricao;modulo;prateleira;posicao;capacidade;exposto. Como alternativa à capacidade, informe frentes;empilhar;fundo (estimativa a conferir). JSON: objeto com nome, versao, cenario e itens. PDFs/ZIPs ilustrados ainda exigem extração e validação; não são interpretados automaticamente nesta fase.</p>
  <div class="inline-status" data-ambientacao="status" aria-live="polite">Importe o guia novo para visualizar a comparação.</div>
 </section>
 <section class="panel ambientacao-panel" data-ambientacao="results" hidden>
  <h3>2. Conferir diferenças e necessidades</h3>
  <p data-ambientacao="summary"></p>
  <div class="table-wrap ambientacao-table-wrap">
   <table class="ambientacao-table"><thead><tr><th>Produto</th><th>Local</th><th>Diferença</th><th>Capac.</th><th>Exposto</th><th>Necessidade</th><th>CAPTAÇÃO</th><th>LOJA</th><th>Separar</th><th>Observação</th></tr></thead><tbody data-ambientacao="rows"></tbody></table>
  </div>
  <p class="ambientacao-note">A quantidade exposta é informada no guia e precisa ser confirmada fisicamente. Não confundir saldo LOJA com unidades já expostas. Combos exigem composição validada. Nenhuma substituição automática é realizada.</p>
 </section></div>`;
 const q=name=>root.querySelector('[data-ambientacao="'+name+'"]');
 const status=(message,error=false)=>{q("status").textContent=message;q("status").classList.toggle("is-error",error);};
 function render(){
  if(!current){q("results").hidden=true;q("stock").disabled=true;return;}
  q("stock").disabled=false;q("results").hidden=false;
  const plan=createAmbientacaoPlan(current,previous,balances);
  const changed=plan.filter(x=>x.mudanca!=="MANTER").length;
  const exception=plan.filter(x=>x.excecao).length;
  q("summary").textContent=current.nome+" · versão "+current.versao+" · cenário "+current.cenario+" · "+plan.length+" posições · "+changed+" mudanças · "+exception+" pendências de saldo";
  q("rows").innerHTML=plan.map(rowHtml).join("");
 }
 async function loadFile(kind,input){
  const file=input.files?.[0];if(!file)return;
  if(file.size>2000000)throw new Error("Arquivo acima do limite de 2 MB por guia.");
  const guide=parseGuideFile(await file.text(),file.name);
  if(kind==="current")current=normalizeGuide(guide);else previous=normalizeGuide(guide);
  balances={};warehouseLoaded=null;render();
  status("Guia "+(kind==="current"?"novo":"anterior")+" importado e validado. Confira SKU, capacidade, posição e cenário antes de executar.");
 }
 for(const type of ["current","previous"])q(type).addEventListener("change",async event=>{
  try{await loadFile(type,event.target);}catch(e){if(type==="current")current=null;else previous=null;balances={};warehouseLoaded=null;render();status("Falha ao importar: "+e.message,true);}
 });
 q("stock").addEventListener("click",async()=>{
  const user=getUser(),warehouse=getWarehouse();
  if(!user||!isCurrent()||!["ADMINISTRADOR","SUPERVISOR","OPERADOR"].includes(user.role)){status("Acesso não autorizado.",true);return;}
  if(!current){status("Importe o guia novo.",true);return;}
  if(previous&&current.cenario!==previous.cenario){status("Cenários diferentes: confira a comparação antes de utilizar o planejamento.",true);return;}
  const button=q("stock");button.disabled=true;status("Consultando posições ativas da CAPTAÇÃO e LOJA...");
  try{
    const compare=createAmbientacaoPlan(current,previous);
    const values=await loadStock(client,warehouse,compare);
    if(!isCurrent()||getWarehouse()!==warehouse||getUser()?.id!==user.id){status("O usuário ou estoque mudou; consulta descartada.",true);return;}
    balances=values;warehouseLoaded=warehouse;render();
    status("Saldos consultados no estoque "+warehouse+". Planejamento não movimenta produtos; conferir exposição física.");
  }catch(e){balances={};warehouseLoaded=null;render();status("Não foi possível consultar saldos: "+e.message,true);}
  finally{button.disabled=false;}
 });
 const controller={refresh(){
  if(getUser()?.id!==owner){owner=getUser()?.id;current=null;previous=null;balances={};warehouseLoaded=null;q("current").value="";q("previous").value="";render();status("Sessão alterada. Reimporte os guias com a conta atual.",true);return;}
  if(warehouseLoaded&&warehouseLoaded!==getWarehouse()){balances={};warehouseLoaded=null;render();status("VD alterado. Consulte novamente os saldos antes de usar o planejamento.");}
 }};
 root._ambientacaoController=controller;
 return controller;
}
