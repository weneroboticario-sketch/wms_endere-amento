import {normalizeGuide,parseGuideFile,createAmbientacaoPlan,aggregateStockPositions} from "./ambientacao-domain.js";
import {escapeHtml} from "./utils.js";
import {extractPdfPlanograms} from "./ambientacao-pdf.js";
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
function rowHtml(x,index,isCurrentRow){
 const label={NOVO:"Novo",INCLUIR:"Incluir",MOVER:"Mudar posição",MANTER:"Manter",CAPACIDADE:"Alterar capacidade",RETIRAR:"Retirar"}[x.mudanca]||x.mudanca;
 const status=x.excecao==="EXPOSICAO_NAO_CONFERIDA"?"Conferir exposição":x.excecao==="SALDO_INSUFICIENTE"?"Estoque insuficiente":x.excecao?"Saldo a conferir":"Conferir fisicamente";
 return '<tr><td><strong>'+esc(x.sku)+'</strong><small>'+esc(x.descricao||"Sem descrição")+'</small></td>'
 +'<td>'+esc(x.modulo)+' / '+esc(x.prateleira)+' / '+esc(x.posicao)+(x.pagina!=null?' <small>Guia PDF · pág. '+format(x.pagina)+'</small>':'')+'</td>'
 +'<td>'+esc(label)+'</td><td>'+format(x.capacidade)+(x.capacidadeOrigem==='DIMENSOES'?' <small>'+(x.frentes!=null?format(x.frentes)+' × '+format(x.empilhar)+' × '+format(x.fundo):'Frentes × Empilhar × Fundo')+'; conferir</small>':'')+'</td><td>'+(isCurrentRow?'<input type="number" min="0" step="1" style="width:80px" data-ambientacao-exposto="'+index+'" aria-label="Quantidade exposta SKU '+esc(x.sku)+'" value="'+(x.exposto==null?'':esc(x.exposto))+'" placeholder="Conferir">':format(x.exposto))+'</td>'
 +'<td>'+format(x.faltante)+'</td><td>'+format(x.captacao)+'</td><td>'+format(x.loja)+'</td>'
 +'<td>'+format(x.retirada)+'</td><td>'+esc(status)+'</td></tr>';
}
export function mountAmbientacao(root,{client,getUser,getWarehouse,isCurrent}){
 if(root.dataset.ambientacaoMounted==="true")return root._ambientacaoController;
 root.dataset.ambientacaoMounted="true";
 let owner=getUser()?.id;
 let current=null,previous=null,balances={},warehouseLoaded=null;
 const pdfOptions={current:[],previous:[]};
 root.innerHTML=`
 <div class="page-title"><div><p class="eyebrow">Operação CAPTAÇÃO → LOJA</p><h2>Ambientação Inteligente</h2></div></div>
 <div class="ambientacao-root">
 <section class="panel ambientacao-panel">
  <h3>1. Importar e conferir guias</h3>
  <p>Planejamento em modo de conferência. Nenhum saldo, tarefa ou transferência é alterado.</p>
  <div class="ambientacao-controls">
   <label>Guia anterior (opcional)<input type="file" data-ambientacao="previous" accept=".pdf,application/pdf,.json,.csv"></label>
   <label>Guia novo<input type="file" data-ambientacao="current" accept=".pdf,application/pdf,.json,.csv"></label>
   <label data-ambientacao="previousScenarioWrap" hidden>Cenário do guia anterior<select data-ambientacao="previousScenario"></select></label>
   <label data-ambientacao="currentScenarioWrap" hidden>Cenário do guia novo<select data-ambientacao="currentScenario"></select></label>
   <button type="button" class="primary-button" data-ambientacao="stock" disabled>Consultar saldos atuais</button>
  </div>
  <p class="ambientacao-note">PDF é o formato principal: selecione diretamente seu guia de ambientação. Para documentos com dois planogramas, escolha o cenário correto da loja. O leitor identifica códigos, prateleiras e Frentes × Empilhar × Fundo onde houver texto selecionável. Confira o resultado antes de usar; imagens escaneadas e linhas ambíguas não são inventadas. CSV/JSON também continuam disponíveis.</p>
  <div class="inline-status" data-ambientacao="status" aria-live="polite">Importe o guia novo para visualizar a comparação.</div>
 </section>
 <section class="panel ambientacao-panel" data-ambientacao="results" hidden>
  <h3>2. Conferir diferenças e necessidades</h3>
  <p data-ambientacao="summary"></p>
  <div class="table-wrap ambientacao-table-wrap">
   <table class="ambientacao-table"><thead><tr><th>Produto</th><th>Local</th><th>Diferença</th><th>Capac.</th><th>Exposto</th><th>Necessidade</th><th>CAPTAÇÃO</th><th>LOJA</th><th>Separar</th><th>Observação</th></tr></thead><tbody data-ambientacao="rows"></tbody></table>
  </div>
  <p class="ambientacao-note">Informe a quantidade física exposta na coluna Exposto para calcular o que falta. O PDF normalmente não informa essa quantidade. Não confundir saldo LOJA com unidades já expostas. Combos e linhas não reconhecidas precisam de revisão. Nenhuma movimentação ou substituição automática é realizada.</p>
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
  q("rows").innerHTML=plan.map((row,i)=>rowHtml(row,i,i<current.itens.length)).join("");
 }
 function adoptGuide(kind,guide,message){
   if(kind==="current")current=normalizeGuide(guide);else previous=normalizeGuide(guide);
   balances={};warehouseLoaded=null;render();status(message);
 }
 function useSelectedPdfOption(kind){
   const selected=q(kind+"Scenario").value;
   const option=pdfOptions[kind].find(o=>o.cenario===selected);
   if(!option||!option.guide)throw new Error("Cenário sem produtos confiáveis. Confira as tabelas do PDF.");
   adoptGuide(kind,option.guide,"PDF "+(kind==="current"?"novo":"anterior")+" importado. Cenário: "+selected+". "+option.guide.itens.length+" produtos identificados. "+option.warnings.length+" alertas: "+option.warnings.slice(0,5).join(" ")+" Confira o resultado antes de abastecer.");
 }
 async function loadFile(kind,input){
  const file=input.files?.[0];if(!file)return;
  if(file.name.toLowerCase().endsWith(".pdf")){
   status("Lendo diretamente o PDF "+file.name+" no seu dispositivo...");
   const options=await extractPdfPlanograms(file);
   pdfOptions[kind]=options;
   const selector=q(kind+"Scenario");selector.replaceChildren();
   for(const option of options){
    const entry=document.createElement("option");entry.value=option.cenario;
    entry.textContent=option.cenario.replaceAll("_"," ")+" ("+(option.guide?.itens.length||0)+" produtos)";
    selector.appendChild(entry);
   }
   q(kind+"ScenarioWrap").hidden=options.length<2;
   selector.value=(options.find(x=>x.guide)?.cenario||options[0]?.cenario||"");
   useSelectedPdfOption(kind);
   return;
  }
  if(file.size>2000000)throw new Error("Arquivo CSV/JSON acima do limite de 2 MB.");
  pdfOptions[kind]=[];q(kind+"ScenarioWrap").hidden=true;
  const guide=parseGuideFile(await file.text(),file.name);
  adoptGuide(kind,guide,"Guia estruturado importado. Confira SKU, capacidade, posição e cenário antes de executar.");
 }
 for(const type of ["current","previous"])q(type+"Scenario").addEventListener("change",()=>{
  try{useSelectedPdfOption(type);}catch(e){status(e.message,true);}
 });
 q("rows").addEventListener("change",event=>{
  const field=event.target.closest("[data-ambientacao-exposto]");
  if(!field||!current||!isCurrent())return;
  const i=Number(field.dataset.ambientacaoExposto),raw=field.value.trim();
  if(!Number.isSafeInteger(i)||i<0||i>=current.itens.length)return;
  if(raw!==""&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw)))){status("Informe um número inteiro não negativo para a quantidade exposta.",true);return;}
  current.itens[i]={...current.itens[i],exposto:raw===""?null:Number(raw)};
  render();status("Quantidade exposta atualizada somente neste planejamento. Nenhum saldo sistêmico foi alterado.");
 });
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
