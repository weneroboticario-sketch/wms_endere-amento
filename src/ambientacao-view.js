import {parseGuideFile,aggregateStockPositions} from "./ambientacao-domain.js";
import {extractPdfPlanograms} from "./ambientacao-pdf.js";
import {expandAmbientacaoInputs} from "./ambientacao-imports.js";
import {combineAmbientacaoGuides,applyAmbientacaoAction,actionAllowed,ambientacaoMetrics,exportAmbientacaoCsv,refreshAmbientacaoBalances} from "./ambientacao-workflow.js";
import {escapeHtml} from "./utils.js";
import {suggestAmbientacaoAlternatives} from "./ambientacao-alternativas.js";
import {listAmbientacaoPlans,getAmbientacaoPlan,getActiveAmbientacaoPlan,createAmbientacaoPlanRecord,saveAmbientacaoPlanRecord} from "./ambientacao-service.js";
import "./ambientacao.css";
const esc=escapeHtml;
const fmt=n=>n==null?"A conferir":Number(n).toLocaleString("pt-BR");
const staffRoles=["ADMINISTRADOR","SUPERVISOR","OPERADOR","ATENDENTE"];
const labels={PENDENTE:"Pendente",SEPARADO:"Separado",ORGANIZADO:"Organizado",CONFERIDO:"Conferido",APROVADO:"Aprovado",EXCECAO:"Exceção"};
async function loadStock(client,warehouse,rows){
 if(!client||!warehouse)throw new Error("Conexão ou estoque não disponível.");
 const codes=[...new Set(rows.filter(r=>r.mudanca!=="RETIRAR").map(r=>r.sku))],positions=[];
 for(let i=0;i<codes.length;i+=30){
  for(const source of ["CAPTACAO","LOJA"]){
   const {data,error}=await client.from("wms_stock_positions").select("codigo_material,source_type,total_disponivel,total_fisico")
    .eq("warehouse_code",warehouse).eq("source_type",source).eq("active",true).eq("archived",false)
    .in("codigo_material",codes.slice(i,i+30)).limit(1001);
   if(error)throw error;
   if((data||[]).length>=1001)throw new Error("Consulta excedeu o limite; verifique a duplicidade de endereços.");
   positions.push(...(data||[]));
  }
 }
 const balance=aggregateStockPositions(positions);
 for(const code of codes)balance[code]=balance[code]||{captacao:0,loja:0};
 return balance;
}
export function mountAmbientacao(root,{client,getUser,getWarehouse,isCurrent}){
 if(root.dataset.ambientacaoMounted==="true")return root._ambientacaoController;
 root.dataset.ambientacaoMounted="true";
 let owner=getUser()?.id,warehouse=getWarehouse();
 let documents={current:[]},rows=[],balance={},selectedId=null,filter="todos",warnings=[],requestId=0;
 let saved=null,saveBusy=false,searchText="",guideFilter="",visibleLimit=80,detailOpen=false;
 root.innerHTML=[
  '<div class="page-title"><div><p class="eyebrow">CAPTAÇÃO → LOJA</p><h2>Ambientação Inteligente</h2></div></div>',
  '<div class="ambientacao-root"><details class="panel ambientacao-panel ambientacao-setup" data-ambientacao="setup"><summary class="ambientacao-setup-summary"><span><strong>Configuração e histórico do ciclo</strong><small>Importar PDFs, consultar saldos ou recuperar planos</small></span><span class="ambientacao-setup-action">Abrir configurações</span></summary><div class="ambientacao-setup-content">',
  '<div class="ambientacao-head"><div><h3>1. Guias do ciclo atual</h3>',
  '<p class="ambientacao-note">Importe os PDFs somente uma vez por ciclo; o plano fica disponível para toda a equipe do VD até sua conclusão.</p></div>',
  '<button class="ambientacao-outline" data-act="clear" type="button">Limpar</button></div>',
  '<div class="ambientacao-controls"><label>Importar PDFs do ciclo (múltiplos arquivos ou ZIP)',
  '<input type="file" multiple data-ambientacao="current" accept=".pdf,.zip,.csv,.json,application/pdf,application/zip"></label>',
  '',
  '</div>',
  '<p class="ambientacao-note">Ao ativar o ciclo, ficam guardados no WMS os produtos, posições, capacidades e o progresso; não é necessário reimportar os PDFs ao entrar novamente. Cada guia tem seu cenário.</p>',
  '<div class="inline-status" data-ambientacao="status" aria-live="polite">Selecione os guias para iniciar.</div>',
  '<div class="ambientacao-savebar"><label>Identificação do plano<input data-ambientacao="planTitle" placeholder="Ex.: C17/26 — Cabelos + Gôndola Eudora"></label>',
  '<button type="button" data-act="create" class="primary-button">Ativar e guardar ciclo</button>',
  '<button type="button" data-act="save" class="ambientacao-outline">Salvar agora</button>',
  '<button type="button" data-act="finish" class="ambientacao-outline">Concluir plano</button></div>',
  '<div class="ambientacao-savebar"><label>Histórico / outros ciclos do VD<select data-ambientacao="savedPlans"><option value="">Selecione um plano salvo</option></select></label>',
  '<button type="button" data-act="load" class="ambientacao-outline">Abrir plano selecionado</button>',
  '<button type="button" data-act="refreshPlans" class="ambientacao-outline">Atualizar lista</button>',
  '<button type="button" class="ambientacao-outline" data-act="download">Exportar CSV</button></div>',
  '<p class="ambientacao-note" data-ambientacao="savedStatus">Procurando o ciclo ativo deste VD...</p>',
  '<div data-ambientacao="files" class="ambientacao-files"></div></div></details>',
  '<section class="panel ambientacao-panel ambientacao-operation" data-ambientacao="work" hidden>',
  '<div class="ambientacao-head"><div><h3>Fila de ambientação</h3>',
  '<p class="ambientacao-note" data-ambientacao="cycleSummary">Preparando ambientação deste VD...</p></div>',
  '<button class="ambientacao-outline" type="button" data-act="stock" disabled>Atualizar saldos</button></div>',
  '<div class="ambientacao-kpis" data-ambientacao="metrics"></div>',
  '<div class="ambientacao-toolbar"><label class="ambientacao-search-label"><span>Buscar produtos ou prateleiras</span><input type="search" data-ambientacao="search" placeholder="SKU, descrição, guia ou prateleira..." autocomplete="off"></label><label class="ambientacao-guide-label"><span>Guia</span><select data-ambientacao="guideFilter"><option value="">Todos os guias</option></select></label></div>',
  '<div class="ambientacao-filters" data-ambientacao="filters">',
  '<button type="button" data-filter="todos">Todos</button><button type="button" data-filter="pendentes">Pendentes</button>',
  '<button type="button" data-filter="excecoes">Exceções</button><button type="button" data-filter="concluidos">Concluídos</button></div>',
  '<div class="ambientacao-workgrid"><div class="ambientacao-list" data-ambientacao="list">',
  '<p class="ambientacao-list-hint" data-ambientacao="listHint">Escolha uma posição para executar.</p>',
  '<div data-ambientacao="rows" class="ambientacao-cards"></div><button type="button" data-act="showMore" class="ambientacao-outline ambientacao-more" data-ambientacao="showMore" hidden>Mostrar mais produtos</button></div>',
  '<aside class="ambientacao-detail" data-ambientacao="detail" hidden></aside></div>',
  '<details class="ambientacao-disclaimer"><summary>Regras de segurança da ambientação</summary><p>Não substituir produtos, compor kits nem transferir saldos sem autorização. Códigos especiais precisam de validação; nenhuma movimentação é automática.</p></details>',
  '</section></div>'
 ].join("");
 const q=k=>root.querySelector('[data-ambientacao="'+k+'"]');
 const paintSaved=()=>{
  q("savedStatus").textContent=saved?
   "Plano compartilhado · revisão "+saved.revision+" · "+saved.status:
   "Importe os PDFs do ciclo e clique em Ativar e guardar ciclo uma única vez. A partir daí, o WMS retoma automaticamente.";
  q("cycleSummary").textContent=saved?
   (saved.title||"Ciclo ativo")+" · "+(saved.status==="CONCLUIDA"?"Concluído":"Em andamento")+" · alterações sincronizadas":
   "Planejamento do VD · importe e ative o ciclo para iniciar";
 };
 async function refreshSaved(){
  if(!isCurrent())return;
  try{
   const list=await listAmbientacaoPlans(client,getWarehouse());
   const sel=q("savedPlans"),chosen=sel.value;sel.replaceChildren();
   const empty=document.createElement("option");empty.value="";empty.textContent="Selecione um plano salvo";sel.appendChild(empty);
   for(const plan of list){
    const opt=document.createElement("option");opt.value=plan.id;
    opt.textContent=plan.title+" · "+plan.status+" · "+new Date(plan.updated_at).toLocaleDateString("pt-BR");
    sel.appendChild(opt);
   }
   if([...sel.options].some(x=>x.value===chosen))sel.value=chosen;
  }catch(err){notify("Planos compartilhados indisponíveis: "+err.message,true);}
 }
 function adoptSavedPlan(plan){
   requestId++;documents={current:[]};balance={};warnings=[];
   rows=Array.isArray(plan.rows)?plan.rows:[];
   saved={id:plan.id,revision:plan.revision,status:plan.status,title:plan.title,sources:plan.sources||[],cycle_code:plan.cycle_code};
   q("planTitle").value=plan.title;
   selectedId=null;detailOpen=false;q("setup").open=false;
   render();
   notify("Ciclo "+plan.title+" retomado automaticamente. "+rows.length+" posições disponíveis; PDFs não precisam ser anexados novamente.");
 }
 async function resumeActiveCycle(){
  if(!isCurrent()||!getUser())return;
  const request=++requestId,actor=getUser().id,vd=getWarehouse();
  try{
   const plan=await getActiveAmbientacaoPlan(client,vd);
   if(request!==requestId||actor!==getUser()?.id||vd!==getWarehouse()||!isCurrent())return;
   if(!plan){render();notify("Nenhum ciclo ativo. Importe os guias uma única vez e ative o ciclo.");return;}
   adoptSavedPlan(plan);
  }catch(err){notify("Não foi possível recuperar automaticamente o ciclo: "+err.message,true);}
 }
 async function persist(rowsToSave=rows,complete=false){
  if(saveBusy)throw new Error("Uma gravação já está em andamento.");
  if(!isCurrent()||!getUser())throw new Error("Sessão indisponível.");
  saveBusy=true;
  try{
   if(!saved){
    if(!["ADMINISTRADOR","SUPERVISOR"].includes(getUser().role))
     throw new Error("A liderança deve criar o plano compartilhado antes da operação.");
    if(rowsToSave.some(r=>r.status!=="PENDENTE"||r.events.length))
     throw new Error("Crie o plano compartilhado antes de iniciar a bipagem; exporte o planejamento local atual.");
    const title=q("planTitle").value.trim()||"Ambientação "+new Date().toLocaleDateString("pt-BR");
    const sources=documents.current.filter(d=>d.selected>=0).map(d=>({
     arquivo:d.name,guia:d.options[d.selected]?.guide?.nome,
     cenario:d.options[d.selected]?.cenario,versao:d.options[d.selected]?.guide?.versao
    }));
    saved={...(await createAmbientacaoPlanRecord(client,getWarehouse(),title,sources,rowsToSave)),title,sources};
   }else{
    saved={...saved,...(await saveAmbientacaoPlanRecord(client,getWarehouse(),saved.id,saved.revision,rowsToSave,
      complete?"CONCLUIDA":saved.status==="RASCUNHO"?"EM_ANDAMENTO":saved.status))};
   }
   paintSaved();return saved;
  }finally{saveBusy=false;}
 }

 const notify=(s,error=false)=>{q("status").textContent=s;q("status").classList.toggle("is-error",error);};
 const selectedGuides=()=>documents.current.filter(d=>d.selected>=0&&d.options[d.selected]?.guide).map(d=>({guide:d.options[d.selected].guide}));
 function buildPlan(){
  const previous=new Map(rows.map(r=>[r.id,r]));
  const active=selectedGuides();
  if(!active.length){
   if(saved){
    rows=refreshAmbientacaoBalances(rows,balance);
    render();return;
   }
   rows=[];selectedId=null;render();return;
  }
  try{
   rows=combineAmbientacaoGuides(active,[],balance).map(r=>{
    const old=previous.get(r.id);
    if(!old||old.ciclo!==r.ciclo||old.capacidade!==r.capacidade||old.retirada!==r.retirada)return r;
    return {...r,status:old.status,separado:old.separado,organizado:old.organizado,conferido:old.conferido,
     approvedBy:old.approvedBy,responsabilidade:old.responsabilidade,events:old.events,exceptionReason:old.exceptionReason,evidence:old.evidence};
   });
   if(!rows.some(r=>r.id===selectedId)){selectedId=null;detailOpen=false;}
   render();
  }catch(e){rows=[];selectedId=null;render();notify("Revise as categorias e cenários: "+e.message,true);}
 }
 function drawFiles(){
  let html="";
  if(saved&&!documents.current.length){
   html+='<h4>Guias guardados do ciclo ('+saved.sources.length+')</h4>';
   for(const source of saved.sources)html+='<div class="ambientacao-file"><div><strong>'+esc(source.arquivo||source.guia||"Guia")+'</strong><small>'+esc(source.versao||"")+' · '+esc(source.cenario||"PADRAO")+'</small></div></div>';
  }
  for(const kind of ["current"]){
   html+='<h4>Guias do ciclo ('+documents[kind].length+')</h4>';
   documents[kind].forEach((doc,i)=>{
    const opts=doc.options.map((o,j)=>'<option value="'+j+'" '+(doc.selected===j?"selected":"")+'>'+esc(o.cenario.replaceAll("_"," "))+' · '+(o.guide?.itens.length||0)+' produtos</option>').join("");
    html+='<div class="ambientacao-file"><div><strong>'+esc(doc.name)+'</strong><small>'+esc(doc.error||((doc.options[doc.selected]?.guide?.itens.length||0)+" linhas reconhecidas"))+'</small></div>';
    if(opts)html+='<label>Cenário<select data-act="scenario" data-kind="'+kind+'" data-index="'+i+'">'+opts+'</select></label>';
    html+='<button type="button" data-act="remove" data-kind="'+kind+'" data-index="'+i+'">Remover</button>';
    if(doc.errors.length)html+='<details><summary>'+doc.errors.length+' alerta(s)</summary><ul>'+doc.errors.slice(0,30).map(w=>'<li>'+esc(w)+'</li>').join("")+'</ul></details>';
    html+='</div>';
   });
  }
  if(warnings.length)html+='<details><summary>Arquivos não processados ('+warnings.length+')</summary><ul>'+warnings.map(w=>'<li>'+esc(w)+'</li>').join("")+'</ul></details>';
  q("files").innerHTML=html;
 }
 function drawDetail(){
  const r=rows.find(x=>x.id===selectedId);
  if(!r){q("detail").textContent="Selecione um produto.";return;}
  const role=getUser()?.role;
  const options=[["SEPARAR","Bipar / Separar"],["ORGANIZAR","Organizar na LOJA"],["CONFERIR","Confirmar conferência"],
   ["VERIFICAR","Confirmar sem necessidade"],["REMOVER","Retirar da exposição"],["APROVAR","Aprovar"],
   ["RESOLVER","Reabrir exceção"]].filter(([act])=>saved?.status!=="CONCLUIDA"&&actionAllowed(r,act,role));
  let html='<div class="ambientacao-detail-head"><div><small>EXECUÇÃO DA POSIÇÃO</small><h4>'+esc(r.sku)+' — '+esc(r.descricao||"Descrição a conferir")+'</h4></div><button type="button" data-act="closeDetail" aria-label="Fechar detalhes">Fechar ×</button></div>';
  html+='<p>'+esc(r.guia)+' · '+esc(r.prateleira)+' · Guia pág. '+fmt(r.pagina)+'</p>';
  html+='<p class="ambientacao-quantity-summary">Capacidade: <strong>'+fmt(r.capacidade)+'</strong> · Falta: <strong>'+fmt(r.faltante)+'</strong> · CAPTAÇÃO: <strong>'+fmt(r.captacao)+'</strong></p>';
  html+='<p>Separar: <strong>'+fmt(r.retirada)+'</strong> · Separado: '+fmt(r.separado)+' · Conferido: '+fmt(r.conferido)+'</p>';
  if(r.excecao||r.exceptionReason)html+='<p class="ambientacao-warning">'+esc([r.excecao,r.exceptionReason].filter(Boolean).join(" • "))+'</p>';
  const also=rows.filter(x=>x.sku===r.sku&&x.guia===r.guia);
  if(also.length>1)html+='<p class="ambientacao-note">O mesmo SKU aparece em '+also.length+' posições no guia. Elas são mantidas separadas para execução, mas compartilham o saldo do produto.</p>';
  const candidates=suggestAmbientacaoAlternatives(r,rows);
  if(r.excecao||also.length>1){
   html+='<details class="ambientacao-alternatives"><summary>Alternativas para conferência ('+candidates.length+')</summary>';
   if(!candidates.length)html+='<p>Nenhuma opção confirmada dentro dos guias carregados. Consulte o catálogo e a liderança; não substitua automaticamente.</p>';
   for(const c of candidates)html+='<div class="ambientacao-alternative"><strong>'+esc(c.sku)+' — '+esc(c.descricao||"Descrição indisponível")+'</strong><small>'
     +esc(c.prateleira)+' / '+esc(c.posicao)+' · CAPTAÇÃO '+fmt(c.disponivel)+'</small><small>'
     +(c.tipo==="MESMO_SKU_OUTRA_POSICAO"?"Mesmo SKU em outra posição; não é outro produto.":"Descrição semelhante — NÃO é equivalência validada; exige autorização.")+'</small></div>';
   html+='</details>';
  }
  html+='<label>Quantidade já exposta na prateleira<input data-act="exposto" data-row="'+rows.indexOf(r)+'" type="number" min="0" step="1" '+(r.status!=="PENDENTE"?'disabled':'')+' value="'+(r.exposto??"")+'" placeholder="Conferir"></label>';
  html+='<label class="ambientacao-scan">Bipar SKU para executar<input data-detail="scan" autocomplete="off" inputmode="numeric" placeholder="'+esc(r.sku)+'"></label>';
  html+='<label>Quantidade a separar<input data-detail="qty" type="number" min="0" step="1" value="'+(r.retirada??"")+'"></label>';
  html+='<details class="ambientacao-extra"><summary>Responsável, posição e motivo de exceção</summary><div class="ambientacao-extra-fields"><label>Responsável<input data-detail="assignee" value="'+esc(r.responsabilidade)+'" placeholder="Colaborador"></label><label>Prateleira de destino<input data-detail="position" value="'+esc(r.prateleira)+'"></label><label>Motivo da exceção<input data-detail="reason" placeholder="Ruptura, divergência, combo..."></label><p>Guia pág. '+fmt(r.pagina)+' · Frentes × Empilhar × Fundo: '+fmt(r.frentes)+' × '+fmt(r.empilhar)+' × '+fmt(r.fundo)+'</p></div></details>';
  html+='<div class="ambientacao-actions">'+options.map(([act,name])=>'<button type="button" data-act="workflow" data-action="'+act+'">'+esc(name)+'</button>').join("");
  if(saved?.status!=="CONCLUIDA"&&actionAllowed(r,"ATRIBUIR",role))html+='<button type="button" data-act="workflow" data-action="ATRIBUIR">Atribuir</button>';
  if(r.status!=="APROVADO"&&saved?.status!=="CONCLUIDA")html+='<button type="button" data-act="workflow" data-action="EXCECAO">Registrar exceção</button>';
  html+='</div><small>Etapas registradas neste planejamento. Nenhum saldo é movimentado.</small>';
  if(r.events?.length)html+='<details><summary>Histórico de execução ('+r.events.length+')</summary><ul>'+r.events.slice(-15).map(ev=>'<li>'+esc(ev.action)+' — '+esc(ev.by)+' — '+esc(ev.at)+'</li>').join("")+'</ul></details>';
  q("detail").innerHTML=html;
 }
 function render(){
  drawFiles();
  q("work").hidden=!rows.length;
  q("current").disabled=!!saved;
  root.querySelector('[data-act="create"]').disabled=!!saved||!rows.length||!["ADMINISTRADOR","SUPERVISOR"].includes(getUser()?.role);
  root.querySelector('[data-act="finish"]').disabled=!saved||saved.status==="CONCLUIDA"||!["ADMINISTRADOR","SUPERVISOR"].includes(getUser()?.role);
  root.querySelector('[data-act="clear"]').disabled=!!saved&&saved.status!=="CONCLUIDA";
  root.querySelector('[data-act="save"]').disabled=!saved||saved.status==="CONCLUIDA";
  root.querySelector('[data-act="download"]').disabled=!rows.length;
  root.querySelector('[data-act="clear"]').textContent=saved?.status==="CONCLUIDA"?"Iniciar novo ciclo":"Limpar rascunho";
  root.querySelector('[data-act="stock"]').disabled=!rows.length||!isCurrent()||saved?.status==="CONCLUIDA";
  if(!rows.length){q("detail").hidden=true;return;}
  const m=ambientacaoMetrics(rows);
  q("metrics").innerHTML=[
    ["Posições",m.total],["Aguardando",m.pending],["Atenção",m.exceptions],
    ["Concluídas",m.finished],["Progresso",m.percent+"%"]
  ].map(([name,val])=>'<div><strong>'+esc(val)+'</strong><small>'+esc(name)+'</small></div>').join("");
  const guideNames=[...new Set(rows.map(r=>r.guia))].sort((a,b)=>a.localeCompare(b,"pt-BR"));
  const guideSelect=q("guideFilter"),currentGuide=guideFilter;
  guideSelect.replaceChildren();
  const any=document.createElement("option");any.value="";any.textContent="Todos os guias";guideSelect.appendChild(any);
  for(const name of guideNames){const option=document.createElement("option");option.value=name;option.textContent=name;guideSelect.appendChild(option);}
  if(guideNames.includes(currentGuide))guideSelect.value=currentGuide;
  else {guideFilter="";guideSelect.value="";}
  q("filters").querySelectorAll("button").forEach(b=>b.classList.toggle("is-active",b.dataset.filter===filter));
  const normalized=searchText.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  const visible=rows.filter(r=>{
   if(guideFilter&&r.guia!==guideFilter)return false;
   if(filter==="pendentes"&&r.status!=="PENDENTE")return false;
   if(filter==="excecoes"&&!((r.status==="EXCECAO")||(r.excecao&&!["EXPOSICAO_NAO_CONFERIDA","SALDO_NAO_CONFERIDO"].includes(r.excecao))))return false;
   if(filter==="concluidos"&&!["CONFERIDO","APROVADO"].includes(r.status))return false;
   if(!normalized)return true;
   return [r.sku,r.descricao,r.guia,r.modulo,r.prateleira,r.posicao].join(" ").normalize("NFD")
     .replace(/[\u0300-\u036f]/g,"").toLowerCase().includes(normalized);
  });
  q("listHint").textContent=visible.length?visible.length+" posições encontradas · agrupadas por guia e prateleira":"Nenhuma posição encontrada. Ajuste a busca ou os filtros.";
  let previousGroup="";
  const fragments=[];
  for(const r of visible.slice(0,visibleLimit)){
   const i=rows.indexOf(r),group=r.guia+"|"+r.modulo+"|"+r.prateleira;
   if(group!==previousGroup){
    previousGroup=group;
    fragments.push('<div class="ambientacao-group"><strong>'+esc(r.guia)+'</strong><span>'+esc(r.modulo)+' · '+esc(r.prateleira)+'</span></div>');
   }
   const attention=r.status==="EXCECAO"||(r.excecao&&!["EXPOSICAO_NAO_CONFERIDA","SALDO_NAO_CONFERIDO"].includes(r.excecao));
   const flag=attention?"Atenção":r.status==="PENDENTE"&&r.exposto==null?"Conferir exposição":labels[r.status]||r.status;
   const category=attention?"warning":r.status==="APROVADO"?"done":"neutral";
   fragments.push('<button type="button" data-act="select" data-row="'+i+'" class="ambientacao-item '+(r.id===selectedId&&detailOpen?"is-selected":"")+'">'
    +'<span class="ambientacao-item-main"><strong class="ambientacao-sku">'+esc(r.sku)+'</strong><span class="ambientacao-description">'+esc(r.descricao||"Descrição a conferir")+'</span>'
    +'<small>Posição '+esc(r.posicao)+'</small></span>'
    +'<span class="ambientacao-item-side"><span class="ambientacao-pill '+category+'">'+esc(flag)+'</span>'
    +'<small>Falta: <strong>'+fmt(r.faltante)+'</strong> · Separar: <strong>'+fmt(r.retirada)+'</strong></small></span>'
    +'<span class="ambientacao-item-arrow" aria-hidden="true">›</span></button>');
  }
  q("rows").innerHTML=fragments.join("");
  q("showMore").hidden=visible.length<=visibleLimit;
  q("showMore").textContent="Mostrar mais "+Math.min(80,visible.length-visibleLimit)+" de "+(visible.length-visibleLimit)+" posições";
  q("detail").hidden=!detailOpen;
  root.querySelector(".ambientacao-workgrid").classList.toggle("has-detail",detailOpen);
  if(detailOpen)drawDetail();
  paintSaved();
 }
 async function importFiles(kind,fileList){
  if(saved)throw new Error("O ciclo já está ativo. Conclua-o antes de importar um novo conjunto de guias.");
  const request=++requestId;
  notify("Lendo os PDFs e identificando os cenários...");
  const expanded=await expandAmbientacaoInputs(fileList);warnings.push(...expanded.warnings);
  for(const file of expanded.files){
   if(request!==requestId||!isCurrent())return;
   const doc={name:file.name,options:[],selected:-1,errors:[],error:""};
   try{
    doc.options=file.name.toLowerCase().endsWith(".pdf")?await extractPdfPlanograms(file):
      [{cenario:"PADRAO",guide:parseGuideFile(await file.text(),file.name),warnings:[]}];
    doc.selected=doc.options.findIndex(o=>o.guide);
    doc.errors=doc.options.flatMap(o=>o.warnings||[]);
    if(doc.selected<0)doc.error="Não foram identificadas linhas completas; confira os alertas.";
   }catch(e){doc.error=e.message;doc.errors=[e.message];}
   saved=null;paintSaved();
   const existing=documents[kind].findIndex(d=>d.name===doc.name);
   if(existing>=0)documents[kind][existing]=doc;else documents[kind].push(doc);
   if(documents[kind].length>40){documents[kind].length=40;warnings.push("Máximo de 40 guias.");break;}
   balance={};buildPlan(); // o progresso dos outros arquivos é preservado durante o lote
  }
  const recognized=documents[kind].filter(d=>d.selected>=0).length;
  notify(recognized+" guia(s) reconhecido(s) para o ciclo. Revise os cenários e ative o ciclo uma única vez.",!recognized);
 }
 for(const kind of ["current"])q(kind).addEventListener("change",async e=>{
  const list=Array.from(e.target.files||[]);e.target.value="";
  try{await importFiles(kind,list);}catch(err){notify("Importação interrompida: "+err.message,true);}
 });
 q("files").addEventListener("change",e=>{
  const element=e.target.closest('[data-act="scenario"]');if(!element)return;
  const doc=documents[element.dataset.kind]?.[Number(element.dataset.index)];if(!doc)return;
  if(saved){notify("Não é possível mudar cenários depois de ativar o ciclo.",true);render();return;}
  doc.selected=Number(element.value);balance={};buildPlan();notify("Cenário atualizado. Revise a exposição e consulte os saldos.");
 });
 q("files").addEventListener("click",e=>{
  const b=e.target.closest('[data-act="remove"]');if(!b)return;
  if(saved){notify("O ciclo está salvo; os guias não podem ser removidos sem encerrar a execução.",true);return;}
  documents[b.dataset.kind]?.splice(Number(b.dataset.index),1);
  balance={};buildPlan();notify("Guia removido deste planejamento.");
 });
 q("filters").addEventListener("click",e=>{
  const b=e.target.closest("button[data-filter]");if(!b)return;
  filter=b.dataset.filter;visibleLimit=80;render();
 });
 q("search").addEventListener("input",e=>{searchText=e.target.value;visibleLimit=80;render();});
 q("guideFilter").addEventListener("change",e=>{guideFilter=e.target.value;visibleLimit=80;render();});
 root.querySelector('[data-act="showMore"]').addEventListener("click",()=>{
  visibleLimit+=80;render();
 });
 q("rows").addEventListener("click",e=>{
  const b=e.target.closest('[data-act="select"]');if(!b)return;
  selectedId=rows[Number(b.dataset.row)]?.id;detailOpen=!!selectedId;render();
  if(detailOpen&&root.clientWidth<1050)q("detail").scrollIntoView({block:"nearest",behavior:"smooth"});
 });
 q("detail").addEventListener("change",async e=>{
  const input=e.target.closest('[data-act="exposto"]');if(!input||!isCurrent())return;
  const r=rows[Number(input.dataset.row)];if(!r)return;
  if(r.status!=="PENDENTE"){notify("Etapa já iniciada; não altere a contagem sem reabrir.",true);render();return;}
  const value=input.value.trim();
  if(value&&!/^\d+$/.test(value)){notify("Digite quantidade inteira não negativa.",true);render();return;}
  const n=value===""?null:Number(value);
  if(n!==null&&!Number.isSafeInteger(n)){notify("Quantidade inválida.",true);render();return;}
  const prior=rows;
  let changed=false;
  for(const doc of documents.current){
   const guide=doc.options[doc.selected]?.guide;
   if(guide?.nome!==r.guia||guide?.cenario!==r.cenario)continue;
   const item=guide.itens.find(x=>x.sku===r.sku&&x.modulo===r.modulo&&x.prateleira===r.prateleira&&x.posicao===r.posicao);
   if(item){item.exposto=n;changed=true;break;}
  }
  if(!changed&&saved){rows=rows.map(x=>x.id===r.id?{...x,exposto:n}:x);}
  buildPlan();
  try{
   if(saved)await persist(rows);
   notify("Exposição física "+(saved?"salva no plano compartilhado":"registrada no rascunho local")+". Nenhum saldo alterado.");
  }catch(err){rows=prior;render();notify("Contagem não salva: "+err.message,true);}

 });
 q("detail").addEventListener("click",async e=>{
  const close=e.target.closest('[data-act="closeDetail"]');
  if(close){detailOpen=false;render();return;}
  const b=e.target.closest('[data-act="workflow"]');if(!b||!isCurrent())return;
  const r=rows.find(x=>x.id===selectedId);if(!r)return;
  const d=k=>q("detail").querySelector('[data-detail="'+k+'"]')?.value;
  try{
   if(!saved)throw new Error("Ative e guarde o ciclo antes de iniciar a execução, para preservar todas as atividades.");
   const next=applyAmbientacaoAction(r,b.dataset.action,{
    userId:getUser()?.id,role:getUser()?.role,operationId:crypto.randomUUID(),
    scan:d("scan"),amount:d("qty"),position:d("position"),reason:d("reason"),assignee:d("assignee")
   });
   const nextRows=rows.map(x=>x.id===r.id?next:x);
   await persist(nextRows);
   rows=nextRows;render();
   notify("Ação "+b.dataset.action+" "+(saved?"salva no plano compartilhado":"registrada somente no planejamento local")+" para "+r.sku+".");
  }catch(err){notify(err.message,true);}
 });
 root.addEventListener("click",async e=>{
  const b=e.target.closest("button[data-act]");if(!b)return;
  if(["create","save","finish","load","refreshPlans"].includes(b.dataset.act)){
   if(!isCurrent())return;
   b.disabled=true;
   try{
    if(b.dataset.act==="refreshPlans"){await refreshSaved();notify("Planos atualizados.");}
    else if(b.dataset.act==="load"){
     const id=q("savedPlans").value;if(!id)throw new Error("Selecione um plano salvo.");
     const plan=await getAmbientacaoPlan(client,getWarehouse(),id);
     adoptSavedPlan(plan);
    }else if(b.dataset.act==="create"){
     if(saved)throw new Error("Já existe plano compartilhado ativo; use Salvar alterações.");
     await persist();q("setup").open=false;render();await refreshSaved();
     notify("Ciclo ativado e salvo no WMS. Os PDFs não precisam ser anexados novamente até a conclusão.");
    }else if(b.dataset.act==="save"){
     if(!rows.length)throw new Error("Importe ao menos um guia.");
     await persist();await refreshSaved();notify("Progresso salvo com revisão "+saved.revision+".");
    }else if(b.dataset.act==="finish"){
     if(!saved)throw new Error("Crie o plano compartilhado primeiro.");
     await persist(rows,true);render();await refreshSaved();notify("Ambientação concluída. O ciclo permanece no histórico e outro já pode ser iniciado.");
    }
   }catch(err){notify("Não foi possível concluir: "+err.message,true);}
   finally{b.disabled=false;}
   return;
  }
  if(b.dataset.act==="stock"){
   if(!isCurrent()||!staffRoles.includes(getUser()?.role)){notify("Acesso não autorizado.",true);return;}
   const actor=getUser().id,vd=getWarehouse(),request=requestId;
   const oldRows=rows,oldBalance=balance;b.disabled=true;
   notify("Consultando saldos atuais do "+vd+"...");
   try{
    if(saved?.status==="CONCLUIDA")throw new Error("Ciclo concluído é somente leitura.");
    const values=await loadStock(client,vd,rows);
    if(actor!==getUser()?.id||vd!==getWarehouse()||request!==requestId||!isCurrent())throw new Error("VD, usuário ou arquivos foram alterados.");
    balance=values;buildPlan();
    if(saved)await persist(rows);
    notify("Saldos CAPTAÇÃO/LOJA "+(saved?"consultados e salvos no ciclo":"consultados no rascunho")+". Confira a contagem física.");
   }catch(err){
    if(request===requestId&&actor===getUser()?.id&&vd===getWarehouse()){
     rows=oldRows;balance=oldBalance;render();
    }
    notify("Falha ao atualizar saldos: "+err.message,true);
   }finally{b.disabled=!rows.length||!isCurrent()||saved?.status==="CONCLUIDA";}
  }else if(b.dataset.act==="clear"){
   if(saved&&saved.status!=="CONCLUIDA"){notify("Ciclo ativo protegido. Conclua o ciclo antes de iniciar outro; a opção Limpar não apaga ambientações salvas.",true);return;}
   requestId++;documents={current:[]};rows=[];balance={};saved=null;detailOpen=false;q("setup").open=true;paintSaved();selectedId=null;warnings=[];render();
   notify("Rascunho local limpo. Nenhum plano ou estoque foi excluído.");
  }else if(b.dataset.act==="download"&&rows.length){
   const csv=exportAmbientacaoCsv(rows),url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
   const link=document.createElement("a");link.href=url;
   link.download="ambientacao-"+getWarehouse()+"-"+new Date().toISOString().slice(0,10)+".csv";link.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
 });
 const controller={refresh(){
  if(getUser()?.id!==owner){
   owner=getUser()?.id;requestId++;documents={current:[]};rows=[];balance={};saved=null;paintSaved();selectedId=null;warnings=[];
   render();resumeActiveCycle();return;
  }
  if(getWarehouse()!==warehouse){
   warehouse=getWarehouse();balance={};saved=null;paintSaved();rows=[];documents={current:[]};buildPlan();resumeActiveCycle();
  }else if(saved&&!saveBusy){
   // The team may have updated the plan on another device while this screen was closed.
   resumeActiveCycle();
  }
 }};
 root._ambientacaoController=controller;q("setup").open=true;render();refreshSaved();resumeActiveCycle();return controller;
}