const labels = { RUPTURA:"Ruptura confirmada", ABASTECER:"Abastecimento preventivo", CONFERIR_ENDERECO:"Conferir endereço", COBERTURA_BAIXA:"Cobertura baixa", EM_ATENDIMENTO:"Já possui pedido", BASE_NAO_CONFIRMADA:"Saldo não confirmado", PREVISAO_DESATUALIZADA:"Previsão desatualizada", NAO_COMERCIAL_CONFIRMADO:"Sem confirmação comercial", NORMAL:"Sem ação imediata" };
const scopes = new WeakMap();
const nf = new Intl.NumberFormat("pt-BR", {maximumFractionDigits: 2});
const date = new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Cuiaba"});
export function formatIntelligenceQuantity(value) { return value==null || value==="" || !Number.isFinite(Number(value)) ? "Não confirmado" : nf.format(Number(value)); }
export function normalizedIntelligenceSku(sku) { const value=String(sku??"").trim(); return /^\d+$/.test(value) ? value.padStart(5,"0") : value; }
const formatDate = value => value && !Number.isNaN(Date.parse(value)) ? date.format(new Date(value)) : "Não registrada";
function node(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}
function labelValue(label,value){const e=node("div",null,"intel-metric");e.append(node("span",label),node("strong",value));return e;}
function button(text,action){const b=node("button",text,"secondary-button");b.type="button";b.addEventListener("click",action);return b;}
function status(el,text){el.textContent=text;}
export function mountPriorityDashboard(root,{client,warehouse,actor,isCurrent,openSku}){
 if(!root)return;
 const scopeKey=actor+":"+warehouse;
 if(scopes.get(root)===scopeKey && !root.hidden)return;
 scopes.set(root,scopeKey);root.replaceChildren();root.hidden=warehouse!=="VDCG";if(root.hidden)return;
 const heading=node("div",null,"panel-header");
 heading.append(node("h3","Central de prioridades"));
 const note=node("p","Cruza a previsão com os saldos confirmados. Não cria pedidos automaticamente.","intel-note");
 const message=node("p","Carregue quando precisar analisar a operação.","inline-status");
 message.setAttribute("role","status");
 const body=node("div");let busy=false;
 const refresh=button("Analisar prioridades",async()=>{
  if(busy||!isCurrent())return;
  busy=true;refresh.disabled=true;body.replaceChildren();status(message,"Consultando estoque e atividades…");
  try{
   let query=client.rpc("wms_product_priority_dashboard",{p_warehouse_code:warehouse});
   if(globalThis.AbortSignal?.timeout)query=query.abortSignal(globalThis.AbortSignal.timeout(20000));
   const {data,error}=await query;
   if(!isCurrent()||scopes.get(root)!==scopeKey)return;
   if(error)throw error;
   if(!data?.available){status(message,data?.reason||"Base indisponível.");return;}
   status(message,"Previsão: "+formatDate(data.source_at)+" · Consulta: "+formatDate(data.generated_at));
   renderReport(body,data,openSku);
  }catch{
   if(isCurrent()&&scopes.get(root)===scopeKey)status(message,"Não foi possível confirmar as prioridades. Tente novamente.");
  }finally{busy=false;refresh.disabled=false;}
 });
 heading.append(refresh);root.append(heading,note,message,body);
}
function renderReport(root,data,openSku){
 const sources=node("div",null,"intel-sources");
 for(const source of ["LOJA","CAPTACAO"]){
  const b=(data.sources||[]).find(x=>x.source_type===source);
  sources.append(node("p",(source==="LOJA"?"Loja":"Captação")+": "+(b?.confirmed?"Carga confirmada ":"Carga não confirmada ")+formatDate(b?.finished_at),b?.confirmed?"intel-source-ok":"intel-source-warn"));
 }
 const grid=node("div",null,"intel-grid");
 for(const k of ["ABASTECER","RUPTURA","CONFERIR_ENDERECO","COBERTURA_BAIXA","EM_ATENDIMENTO","BASE_NAO_CONFIRMADA","PREVISAO_DESATUALIZADA","NAO_COMERCIAL_CONFIRMADO"])grid.append(labelValue(labels[k],formatIntelligenceQuantity(data.counts?.[k]??0)));
 grid.append(labelValue("Antilhas",formatIntelligenceQuantity(data.antilhas)),labelValue("Perfumaria sem segmento",formatIntelligenceQuantity(data.perfumery_pending)));
 root.append(sources,grid);
 const toolbar=node("div",null,"intel-toolbar"), select=node("select");
 select.setAttribute("aria-label","Filtrar prioridade");
 for(const k of ["ABASTECER","RUPTURA","CONFERIR_ENDERECO","COBERTURA_BAIXA","EM_ATENDIMENTO","BASE_NAO_CONFIRMADA","PREVISAO_DESATUALIZADA"]){const o=node("option",labels[k]);o.value=k;select.append(o);}
 const route=button("Ordenar por endereço",()=>{byAddress=!byAddress;route.textContent=byAddress?"Ordenar por demanda":"Ordenar por endereço";draw();});
 let byAddress=false;toolbar.append(select,route);root.append(node("h4","Produtos prioritários"),toolbar);
 const list=node("div",null,"intel-list");root.append(list);
 function draw(){
  list.replaceChildren();
  const items=(data.items||[]).filter(r=>r.situation===select.value).slice();
  if(byAddress)items.sort((a,b)=>(a.capture_location||"~").localeCompare(b.capture_location||"~","pt-BR",{numeric:true}));
  if(!items.length){list.append(node("p","Nenhum produto nesta prioridade.","intel-note"));return;}
  list.append(node("p","Até 15 produtos com maior demanda nesta prioridade. Confirme antes de agir.","intel-note"));
  for(const item of items){
   const card=node("article",null,"intel-item");
   card.append(node("strong",item.sku+" — "+item.product_description),node("p",item.brand+" · "+item.category+" · Classe "+item.abc_class,"intel-note"));
   const values=node("div",null,"intel-grid intel-grid-small");
   for(const [k,v] of [["DDV previsto",item.forecast_daily_demand],["Loja",item.store_available],["Captação",item.capture_available],["Cobertura loja (dias)",item.store_coverage_days]])values.append(labelValue(k,formatIntelligenceQuantity(v)));
   card.append(values,node("p","Endereço: "+(item.capture_location||"Não confirmado")+" · Pedidos abertos: "+formatIntelligenceQuantity(item.open_requests),"intel-note"),button("Consultar SKU",()=>openSku(item.sku)));
   list.append(card);
  }
 }
 select.addEventListener("change",draw);draw();
 const a=node("details",null,"intel-activity");a.append(node("summary","Atividade de hoje por colaborador e categoria"));
 a.append(node("p","Solicitações e conclusões são contabilizadas pelo autor registrado; sem avaliação automática.","intel-note"));
 const activity=node("div",null,"intel-list");
 for(const row of data.activity||[]){const item=node("article",null,"intel-item");item.append(node("strong",row.actor_name),node("p",row.category,"intel-note"),node("p","Solicitou: "+formatIntelligenceQuantity(row.requested)+" · Concluiu: "+formatIntelligenceQuantity(row.completed)+" · Unidades concluídas: "+formatIntelligenceQuantity(row.units)));activity.append(item);}
 if(!activity.children.length)activity.append(node("p","Nenhuma atividade registrada hoje.","intel-note"));
 a.append(activity);root.append(a);
}
export function mountSkuIntelligence(root,{client,sku,warehouse,isCurrent}){
 if(!root)return;
 root.replaceChildren();root.hidden=warehouse!=="VDCG"||!sku;
 if(root.hidden)return;
 const details=node("details",null,"intel-sku-details");details.append(node("summary","Classificação e demanda prevista"));
 const content=node("div");details.append(content);root.append(details);let loaded=false,busy=false;
 details.addEventListener("toggle",async()=>{
  if(!details.open||loaded||busy||!isCurrent())return;
  busy=true;status(content,"Carregando informações complementares…");
  try{
   let query=client.from("wms_product_intelligence").select("brand,category,abc_class,product_phase,perfumery_segment,is_antilhas,forecast_daily_demand,target_coverage_days,safety_stock,replacement_sku,launch_cycle,deactivation_cycle,source_at").eq("warehouse_code",warehouse).eq("sku",normalizedIntelligenceSku(sku)).limit(1);
   if(globalThis.AbortSignal?.timeout)query=query.abortSignal(globalThis.AbortSignal.timeout(5000));
   const {data,error}=await query;if(!isCurrent()||!root.contains(details))return;if(error)throw error;
   const r=data?.[0];content.replaceChildren();if(!r){status(content,"Sem cadastro complementar para este SKU.");loaded=true;return;}
   content.append(node("p",r.brand+" · "+r.category+" · Classe "+r.abc_class+(r.is_antilhas?" · Antilhas":r.category==="PERFUMARIA"?" · "+(r.perfumery_segment||"Segmento pendente"):"")));
   const g=node("div",null,"intel-grid intel-grid-small");
   for(const [k,v] of [["DDV previsto",r.forecast_daily_demand],["Cobertura alvo (dias)",r.target_coverage_days],["Estoque de segurança",r.safety_stock]])g.append(labelValue(k,v==null?"Não informado":formatIntelligenceQuantity(v)));
   content.append(g,node("p",[r.product_phase,r.launch_cycle?"Lançamento: "+r.launch_cycle:"",r.deactivation_cycle?"Desativação: "+r.deactivation_cycle:"",r.replacement_sku?"DPARA: "+r.replacement_sku:""].filter(Boolean).join(" · "),"intel-note"),node("p","Fonte: "+formatDate(r.source_at)+". Previsão, não vendas realizadas. Não altera saldo nem reposição.","intel-note"));loaded=true;
  }catch{if(isCurrent()&&root.contains(details))status(content,"Não foi possível consultar. Feche e abra para tentar novamente.");}
  finally{busy=false;}
 });
}
