import {photoContext, showPhoto} from './collector-photos.js';

import { getCatalogProductReference, isAllowedProductImage } from './catalog-product-images.js';

const ACTIVE = ["PENDENTE", "EM_CONTAGEM", "AGUARDANDO_VALIDACAO"];
const REASONS = ["Falta na exposição","Suspeita de divergência","Cliente aguardando","Produto não localizado","Produto totalmente alocado","Outro motivo"];
const LABELS = { PENDENTE:"Aguardando contagem", EM_CONTAGEM:"Em contagem", AGUARDANDO_VALIDACAO:"Aguardando validação", CONCLUIDA:"Concluída", SEM_VERIFICACAO:"Motivo registrado, sem verificação" };
export function normalizeVerificationSku(sku) {
  const value=String(sku??"").trim();
  if(!/^\d{1,8}$/.test(value))throw new Error("Informe um SKU numérico válido.");
  return value.replace(/^0+(?=\d)/,"");
}
export function parsePhysicalCount(value) {
  if(String(value??"").trim()===""||!/^\d{1,7}$/.test(String(value).trim()))throw new Error("Informe a quantidade física contada (zero é válido).");
  return Number(value);
}
export function countDifference(count,physical) { return count==null||physical==null?null:Number(count)-Number(physical); }
export function buildVerificationPayload({warehouse,sku,source,reason,note="",choice,area,location,quantity}) {
  if(!["SIM","NAO"].includes(choice))throw new Error("Informe se precisa de verificação.");
  if(!REASONS.includes(reason))throw new Error("Selecione o motivo da solicitação.");
  if(reason==="Outro motivo"&&note.trim().length<3)throw new Error("Descreva o motivo.");
  const verify=choice==="SIM";
  if(verify&&(!["LOJA","CAPTACAO"].includes(area)||!String(location??"").trim()))throw new Error("Informe o setor e a prateleira/endereço efetivamente contado.");
  return {warehouse_code:warehouse,sku:normalizeVerificationSku(sku),source,reason,note:note.trim(),wants_verification:verify,observed_area:verify?area:null,observed_location:verify?String(location).trim():null,observed_qty:verify?parsePhysicalCount(quantity):null};
}
function el(tag,text,parent,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;parent?.append(n);return n;}
function button(parent,text,handler,primary=false){const b=el("button",text,parent,primary?"primary-button":"secondary-button");b.type="button";if(handler)b.addEventListener("click",handler);return b;}
function field(parent,label,type="text"){const l=el("label",label,parent);const n=el("input",null,l);n.type=type;if(type==="number"){n.min="0";n.step="1";n.max="9999999";}return n;}
function choiceField(parent,label,options){const l=el("label",label,parent),s=el("select",null,l);for(const [v,t] of options){const o=el("option",t,s);o.value=v;}return s;}
function feedback(parent){const n=el("p","",parent,"inline-status");n.setAttribute("role","status");return n;}
function showStatus(n,t,error=false){n.textContent=t;n.className="inline-status "+(error?"error":"");}
const fmt=v=>v==null?"Não importado":String(v)+" un.";
const stamp=v=>v?new Date(v).toLocaleString("pt-BR"):"—";
function check(ctx){if(!ctx?.client||!ctx.isCurrent())throw new Error("Usuário ou estoque mudou. Abra novamente.");}
async function result(ctx,query){check(ctx);const r=await query;check(ctx);if(r.error){if(r.error.code==="23505")throw new Error("Já existe uma verificação aberta deste SKU na unidade. Consulte a fila.");throw new Error(r.error.message||"Falha na comunicação com o WMS.");}return r.data;}
const safeImage = isAllowedProductImage;
const photoCache=new Map();
const queueListeners=new WeakMap();
export function mountProductPhoto(host,ctx,rawSku,{editable=false,compact=false,editorHost=null}={}){
  if(!ctx?.client||!ctx.isCurrent())return;
  let sku;try{sku=normalizeVerificationSku(rawSku);}catch{return;}
  const box=el("div",null,host,"wms-product-photo");
  const visual=el("div",null,box,"wms-product-photo-visual");
  const status=el("span","Consultando foto do produto…",visual,"muted");
  if(compact){box.classList.add("wms-product-photo-compact");box.hidden=true;}
  const active=()=>box.isConnected&&ctx.isCurrent();
  const key=ctx.actor+":"+sku;
  const cache=photoContext(sku,'reference');
  const draw=(row,cached)=>{
    if(!active())return;
    visual.replaceChildren();
    if(row&&safeImage(row,sku)){
      const img=el("img",null,visual);img.alt="Foto de referência do SKU "+sku;img.loading="lazy";img.decoding="async";img.referrerPolicy="no-referrer";
      if(row.source_document)img.title="Revista "+row.brand+" • página "+row.source_page+" do PDF • ciclo 2026-17";
      else if(row.source_product_name)img.title="Foto oficial: "+row.source_product_name+(row.match_type==='REVIEWED_NAME'?" • referência associada por nome e características":"");
      img.addEventListener("error",()=>{const fallback=getCatalogProductReference(sku);if(fallback&&row!==fallback){draw(fallback);return;}visual.replaceChildren();if(compact)box.hidden=true;else el("span","Foto indisponível. Confira pelo código.",visual,"muted");},{once:true});
      if(compact)box.hidden=false;
      showPhoto(img,row,cache,cached);
    }else if(compact)box.hidden=true;
    else el("span","Sem foto validada para este SKU",visual,"muted");
  };
  const load=async()=>{
    try{
      const local=cache && await cache.read();
      if(local){
        const saved={image_url:local.url,source_url:local.source};
        const row=safeImage(saved,sku)?saved:getCatalogProductReference(sku);
        if(row?.image_url===local.url){draw(row,local);return;}
      }
      let cached=photoCache.get(key);
      if(!cached||Date.now()-cached.at>60000){
        const promise=result(ctx,ctx.client.from("wms_product_images").select("sku,image_url,source_url").eq("sku",sku).maybeSingle());
        cached={at:Date.now(),promise};photoCache.set(key,cached);
      }
      const saved=await cached.promise;
      draw(safeImage(saved,sku)?saved:getCatalogProductReference(sku));
    }catch{photoCache.delete(key);if(active()){const fallback=getCatalogProductReference(sku);if(fallback)draw(fallback);else if(compact)box.hidden=true;else status.textContent="Foto indisponível. Confira pelo SKU.";}}
  };
  // Host may be appended immediately after this call.
  window.queueMicrotask(load);
  if(editable&&ctx.supervisor){
    const details=el("details",null,editorHost||box,"wms-product-photo-editor");el("summary",compact?"Gerenciar foto":"Cadastrar / atualizar foto oficial",details);
    const url=field(details,"URL da imagem oficial (CDN GB)","url"),source=field(details,"Página oficial do produto","url");
    const confirm=field(details,"Conferi o código e a versão da embalagem","checkbox");
    const message=feedback(details);
    button(details,"Salvar foto",async function(){
      try{
        if(!confirm.checked)throw new Error("Confirme que o SKU da embalagem corresponde ao cadastro.");
        const row={sku,image_url:url.value.trim(),source_url:source.value.trim(),updated_at:new Date().toISOString()};
        if(!safeImage(row,sku))throw new Error("Use a foto oficial do mesmo SKU na CDN GB e a página oficial da marca.");
        this.disabled=true;await result(ctx,ctx.client.from("wms_product_images").upsert(row));
        if(cache) await Promise.all([cache.forget(),photoContext(sku,'official')?.forget()]);
        photoCache.delete(key);await load();showStatus(message,"Foto vinculada ao SKU "+sku+".");
      }catch(e){showStatus(message,e.message,true);}finally{this.disabled=false;}
    });
  }
}
export function openStockVerification(ctx,{sku:rawSku,source="CONSULTA_SKU",reason:prefill="",onSaved}={}){
  check(ctx);const sku=normalizeVerificationSku(rawSku);
  const dialog=el("dialog",null,document.body,"wms-verification-dialog");
  const form=el("form",null,dialog,"wms-verification-form");
  el("h3","Motivo e verificação • SKU "+sku,form);
  el("p","Este registro não cria reposição nem altera o saldo. Informe a necessidade real.",form,"muted");
  mountProductPhoto(form,ctx,sku);
  const reason=choiceField(form,"Por que está solicitando?",[["","Selecione o motivo"],...REASONS.map(x=>[x,x])]);
  if(REASONS.includes(prefill))reason.value=prefill;
  const notes=el("textarea",null,el("label","Detalhes / motivo complementar",form));notes.maxLength=2000;notes.rows=2;if(prefill&&!REASONS.includes(prefill))notes.value=prefill;
  const choice=choiceField(form,"Precisa de verificação de estoque?",[["","Selecione"],["SIM","Sim, solicitar contagem"],["NAO","Não, registrar somente o motivo"]]);
  const observed=el("div",null,form,"wms-verification-fields");observed.hidden=true;
  const area=choiceField(observed,"Onde você contou?",[["","Selecione o setor"],["LOJA","Loja"],["CAPTACAO","Captação / estoque"]]);
  const location=field(observed,"Prateleira, endereço ou local observado");location.maxLength=300;
  const qty=field(observed,"Quantidade física encontrada nesse local","number");qty.placeholder="Informe a contagem, inclusive zero";
  el("p","Não inclua outras prateleiras sem conferir. A equipe fará uma segunda contagem completa.",observed,"muted");
  choice.addEventListener("change",()=>{observed.hidden=choice.value!=="SIM";});
  const status=feedback(form),actions=el("div",null,form,"button-row");
  let busy=false;const close=button(actions,"Fechar",()=>{if(!busy)dialog.close();});
  const submit=button(actions,"Registrar",null,true);submit.type="submit";
  dialog.addEventListener("cancel",e=>{if(busy)e.preventDefault();});
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  form.addEventListener("submit",async e=>{
    e.preventDefault();if(busy)return;
    try{
      const payload=buildVerificationPayload({warehouse:ctx.warehouse,sku,source,reason:reason.value,note:notes.value,choice:choice.value,area:area.value,location:location.value,quantity:qty.value});
      busy=true;submit.disabled=true;close.disabled=true;
      const row=await result(ctx,ctx.client.from("wms_stock_verifications").insert(payload).select("id,status").single());
      document.getElementById("stockVerificationPanel")?.dispatchEvent(new window.Event("wms-verification-refresh"));
      dialog.close();onSaved?.(row);ctx.notify?.(payload.wants_verification?"Verificação registrada na fila de acuracidade.":"Motivo registrado, sem reposição.");
    }catch(e){showStatus(status,e.message,true);}finally{busy=false;submit.disabled=false;close.disabled=false;}
  });
  dialog.showModal();
}
export function mountVerificationAction(host,ctx,sku,source,blocked=false){
  if(!host||!ctx?.client||!ctx.isCurrent())return;
  try{normalizeVerificationSku(sku);}catch{return;}
  button(host,blocked?"Informar motivo / verificar estoque":"Solicitar verificação de estoque",()=>openStockVerification(ctx,{sku,source}));
}
export function mountVerificationQueue(host,ctx){
  if(!host)return;
  const previous=queueListeners.get(host);
  if(!ctx?.client||!ctx.isCurrent()){if(previous)host.removeEventListener("wms-verification-refresh",previous);queueListeners.delete(host);host.replaceChildren();delete host.dataset.scope;return;}
  const scope=ctx.actor+":"+ctx.warehouse+":"+ctx.role;
  if(host.dataset.scope===scope)return;
  if(previous)host.removeEventListener("wms-verification-refresh",previous);
  host.replaceChildren();host.dataset.scope=scope;
  const panel=el("details",null,host,"panel wms-verification-queue");
  const summary=el("summary","Verificação de estoque e acuracidade",panel);
  el("p","Fila independente da reposição. Compare as contagens completas com o saldo físico, sem movimentar estoque.",panel,"muted");
  const status=feedback(panel),search=field(panel,"Pesquisar SKU ou motivo","search");
  const view=choiceField(panel,"Exibir",[["active","Verificações abertas"],["history","Histórico recente e motivos sem verificação"]]);
  const output=el("div",null,panel,"wms-verification-list");
  let rows=[],loading=false,loaded=false;
  const active=()=>panel.isConnected&&ctx.isCurrent();
  const refresh=async()=>{
    if(loading||!active())return;loading=true;showStatus(status,"Consultando verificações…");
    try{
      const open=[];for(let offset=0;;offset+=200){
        const batch=await result(ctx,ctx.client.from("wms_stock_verifications").select("*").eq("warehouse_code",ctx.warehouse).in("status",ACTIVE).order("id").range(offset,offset+199));
        open.push(...batch);if(batch.length<200)break;
      }
      const history=await result(ctx,ctx.client.from("wms_stock_verifications").select("*").eq("warehouse_code",ctx.warehouse).in("status",["CONCLUIDA","SEM_VERIFICACAO"]).order("created_at",{ascending:false}).limit(50));
      if(!active())return;rows=open.concat(history);loaded=true;summary.textContent="Verificação de estoque e acuracidade ("+open.length+" abertas)";
      showStatus(status,open.length+" abertas • "+history.length+" registros recentes.");render();
    }catch(e){if(active())showStatus(status,e.message,true);}finally{loading=false;}
  };
  const mutate=async(row,patch,control,notice)=>{
    control.disabled=true;
    try{
      const updated=await result(ctx,ctx.client.from("wms_stock_verifications").update(patch).eq("id",row.id).eq("status",row.status).select("id").maybeSingle());
      if(!updated)throw new Error("Registro alterado por outro colaborador. Atualize a fila.");
      await refresh();
    }catch(e){showStatus(notice,e.message,true);}finally{control.disabled=false;}
  };
  const render=()=>{
    if(!active())return;output.replaceChildren();
    const term=search.value.trim().toLowerCase(),list=rows.filter(r=>(view.value==="active"?ACTIVE.includes(r.status):!ACTIVE.includes(r.status))&&[r.sku,r.reason,r.note,r.requested_by].join(" ").toLowerCase().includes(term)).sort((a,b)=>b.created_at.localeCompare(a.created_at));
    if(!list.length)el("p","Nenhum registro para este filtro.",output,"muted");
    for(const r of list){
      const card=el("article",null,output,"wms-verification-record");
      el("h4","SKU "+r.sku+" • "+LABELS[r.status],card);
      el("p",(ctx.productName?.(r.sku)||"")+" • "+r.source+" • "+stamp(r.created_at),card,"muted");
      el("p","Motivo: "+r.reason+(r.note?" — "+r.note:""),card);
      el("p","Solicitante: "+(ctx.userName?.(r.requested_by)||r.requested_by),card);
      el("p","Registro inicial — Loja física: "+fmt(r.store_physical)+" | Captação física: "+fmt(r.capture_physical)+" | disponível: "+fmt(r.capture_available),card);
      if(r.wants_verification)el("p","Contagem inicial localizada: "+r.observed_area+" / "+r.observed_location+" = "+fmt(r.observed_qty),card);
      if(r.counted_by)el("p","Responsável: "+(ctx.userName?.(r.counted_by)||r.counted_by),card);
      if(r.counted_at){
        const a=countDifference(r.counted_store,r.count_store_physical),b=countDifference(r.counted_capture,r.count_capture_physical);
        el("p","Conferência completa em "+stamp(r.counted_at)+" — Loja: "+fmt(r.counted_store)+" (sistema "+fmt(r.count_store_physical)+") | Captação: "+fmt(r.counted_capture)+" (sistema "+fmt(r.count_capture_physical)+")",card);
        el("p",a==null||b==null?"Divergência inconclusiva: base ausente em um setor.":"Diferença Loja: "+a+" | Captação: "+b+" | Total: "+(a+b),card);
        el("p","Observação: "+r.count_note,card);
      }
      if(r.reviewed_at)el("p","Validação: "+r.review_note+" • "+(ctx.userName?.(r.reviewed_by)||r.reviewed_by)+" • "+stamp(r.reviewed_at),card);
      const notice=feedback(card);
      if(ctx.canCount&&r.status==="PENDENTE"&&r.requested_by!==ctx.actor){
        button(card,"Assumir conferência",function(){mutate(r,{status:"EM_CONTAGEM"},this,notice);},true);
      }else if(ctx.canCount&&r.status==="EM_CONTAGEM"&&r.counted_by===ctx.actor){
        const store=field(card,"Contagem física completa da Loja","number"),capture=field(card,"Contagem física completa da Captação","number");
        const note=el("textarea",null,el("label","Locais conferidos e observações",card));note.maxLength=2000;
        button(card,"Enviar para validação",function(){
          try{if(note.value.trim().length<3)throw new Error("Informe os locais conferidos.");mutate(r,{status:"AGUARDANDO_VALIDACAO",counted_store:parsePhysicalCount(store.value),counted_capture:parsePhysicalCount(capture.value),count_note:note.value.trim()},this,notice);}
          catch(e){showStatus(notice,e.message,true);}
        },true);
      }else if(ctx.supervisor&&r.status==="AGUARDANDO_VALIDACAO"){
        const note=el("textarea",null,el("label","Parecer da liderança e ação necessária",card));note.maxLength=2000;
        button(card,"Concluir sem alterar saldo",function(){if(note.value.trim().length<3){showStatus(notice,"Informe o parecer.",true);return;}mutate(r,{status:"CONCLUIDA",review_note:note.value.trim()},this,notice);},true);
      }
    }
  };
  search.addEventListener("input",render);view.addEventListener("change",render);
  button(panel,"Atualizar verificações",refresh);
  panel.addEventListener("toggle",()=>{if(panel.open&&!loaded)refresh();});
  const onRefresh=()=>{if(active()&&panel.open)refresh();};queueListeners.set(host,onRefresh);host.addEventListener("wms-verification-refresh",onRefresh);
}
