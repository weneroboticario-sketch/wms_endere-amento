import {createPackingGateway,loadPackingHistory} from './transfer-packing-api.js';
import {reconcilePacking,packingAuditReport,packingAuditExport} from './transfer-packing-audit.js';
import {escapeHtml as h} from './utils.js';
import './transfer-packing.css';
const quantityLabel=item=>item?.quantityType==='CAIXA'||/^(CX|CAIXA|CAIXAS)$/i.test(item?.unit||'')?'caixas':'unidades';
const value=v=>v===null?'Conversão indefinida':String(v);
const historyQuantity=e=>e.audit_version===1?e.quantity:`${e.quantity??'—'} (legado; unidade não validada)`;
const historyReads=e=>e.audit_version===1?e.payload?.code_reads||0:'Não registrado';
export function createPackingController({client,scope,warehouse,items,events,setEvents,accept,refresh,status,playScanSound=()=>{}}){
 const gateway=createPackingGateway({client:{rpc:(...args)=>client().rpc(...args),from:(table)=>client().from(table)},storage:window.sessionStorage,scope});
 let operationInFlight=false;const disabledByOperation=new Map(),readOnlyByOperation=new Map();
 let active=null,selected=null,loaded=false,loadedTransfer='',queue=Promise.resolve(),lastCode='',lastScanRaw='';
 const el=id=>document.getElementById(id);
 const method=raw=>String(raw??el('transferScanInput')?.value??'').trim().replace(/\D/g,'').length>5?'MODO_SCANNER':'MANUAL';
 const pendingSafe=(itemId)=>{try{return itemId===undefined?gateway.pending():gateway.pendingForItem(itemId);}catch{return null;}};
 async function history(t){
  const captured=scope();loaded=false;loadedTransfer='';
  try{const rows=await loadPackingHistory(client(),t.id,warehouse());if(scope()!==captured)return;const ids=new Set(rows.map(e=>e.id));setEvents(rows.concat(events().filter(e=>e.transfer_id===t.id&&!ids.has(e.id))));loaded=true;loadedTransfer=t.id;}
  catch(error){if(scope()===captured)status(`Histórico indisponível: ${error.message}. A rastreabilidade não foi confirmada.`,'error');}
 }
 async function syncItemAfterConflict(t,item){
  if(!t?.id||!item?.id)return false;
  try{
   const result=await client().from('wms_transfer_items').select('*')
    .eq('id',item.id).eq('transfer_id',t.id).eq('warehouse_code',warehouse()).maybeSingle();
   if(result.error||!result.data)return false;
   accept({item:result.data});
   refresh();
   return true;
  }catch{return false;}
 }
 function updateActionButtons(){
  for(const id of ['confirmTransferItemButton','finishPackingButton','packingRetry','packingCancelPending','transferBarcodeCameraButton']){
   const button=el(id);if(!button)continue;
   if(operationInFlight){
    if(!disabledByOperation.has(button))disabledByOperation.set(button,button.disabled);
    button.disabled=true;button.setAttribute('aria-busy','true');
   }else if(disabledByOperation.has(button)){
    button.disabled=disabledByOperation.get(button);button.removeAttribute('aria-busy');disabledByOperation.delete(button);
   }
  }
  for(const id of ['transferScanInput','transferQuantityInput','transferUnitsPerBoxInput','transferTotalUnitsInput']){
   const input=el(id);if(!input)continue;
   if(operationInFlight && !(id==='transferScanInput' && el('packingQuantityMode')?.value==='UNITARIA')){
    if(!readOnlyByOperation.has(input))readOnlyByOperation.set(input,input.readOnly);
    input.readOnly=true;
   }else if(readOnlyByOperation.has(input)){
    input.readOnly=readOnlyByOperation.get(input);readOnlyByOperation.delete(input);
   }
  }
 }
 function beginOperation(){
  if(operationInFlight||gateway.isBusy())return false;
  operationInFlight=true;updateActionButtons();return true;
 }
 function endOperation(){operationInFlight=false;updateActionButtons();}
 async function reconcileOnResume(){
  const request=pendingSafe();
  if(!active||!request||request.p_transfer_id!==active.id||document.visibilityState==='hidden'||el('transferWorkSection')?.hidden||
     !['SEPARACAO_CONCLUIDA','EM_LACRE','EM_MONTAGEM_CAIXA','CORRECAO_SOLICITADA','EM_CORRECAO'].includes(active.status)||!beginOperation())return;
  const captured=scope();
  try{
   const result=await gateway.reconcile();
   if(!result||result.stale||scope()!==captured)return;
   if(!result.cancelled)accept(result.data);
   if(String(request.p_item_id)===String(selected?.id)){
    el('transferQuantityInput').value='';
    if(el('transferTotalUnitsInput'))el('transferTotalUnitsInput').value='';
   }
   status(result.cancelled?'Operação anterior cancelada no servidor. Confira o físico antes de lançar novamente.':'Confirmação anterior recuperada do servidor, sem somar novamente. Confira o saldo atualizado.','success');
   refresh();
  }catch(error){if(scope()===captured)status(error.message,'warning');}
  finally{endOperation();}
 }
 async function perform(t,item,action){
  if(!beginOperation())return false;
  const captured=scope();
  try{
   if(action.operation==='QUANTIDADE_MANUAL'&&item&&!pendingSafe(item.id)){
    const current=Number(item.packedQty||0),separated=Number(item.separatedQty||0),additional=Number(action.quantity);
    if(Number.isFinite(current)&&Number.isFinite(separated)&&Number.isFinite(additional)&&current+additional>separated){
     const label=quantityLabel(item);
     const accepted=window.confirm('ATENÇÃO: valor adicional, não total. Já existem '+current+
       ' '+label+' na caixa. Lançar '+additional+' elevará o total para '+(current+additional)+
       ', acima de '+separated+' '+label+' separadas. Confirma excedente físico?');
     if(!accepted){status('Quantidade não registrada. Informe apenas o restante ou confirme o excedente físico.','warning');return false;}
    }
   }
   const result=await gateway.perform({transferId:t.id,itemId:item?.id,warehouse:warehouse(),revision:item?.packingRevision||0,action:{...action,box_number:el('boxIdInput')?.value||''}});
   if(result.stale||scope()!==captured)return false;
   if(result.cancelled){status('A operação anterior foi cancelada de forma auditada, sem registrar quantidade. Confira o estoque físico e informe novamente apenas o que realmente está na caixa.','warning');refresh();return false;}
   if(result.recoveredPending){accept(result.data);if(String(item?.id)===String(selected?.id)){el('transferQuantityInput').value='';if(el('transferTotalUnitsInput'))el('transferTotalUnitsInput').value='';}status('Operação anterior recuperada sem duplicar unidades. Confira a quantidade atualizada e confirme novamente apenas o restante físico.','warning');refresh();return false;}
   accept(result.data);if(action.operation!=='LEITURA_SKU'){lastCode='';lastScanRaw='';}status('Operação confirmada no servidor.','success');refresh();return true;
  }catch(error){
   if(scope()!==captured)return false;
   const conflict=error.code==='40001'||error.cause?.code==='40001';
   const synchronized=conflict?await syncItemAfterConflict(t,item):false;
   const hint=synchronized?' Os valores foram atualizados do servidor; confira a quantidade restante antes de repetir.':'';
   const pendingRequest=pendingSafe(item?.id);
   const transientStatus=/504|gateway timeout|timed out|timeout|failed to fetch|networkerror/i.test(String(error.message||'')) || Number(error.status)===504;
   const detail=pendingRequest
     ? (transientStatus
       ? ' O servidor não confirmou a operação. NÃO digite a quantidade novamente. Clique em "Tentar novamente a operação" para recuperar o mesmo lançamento, sem duplicar unidades.'
       : ' Operação sem confirmação para este SKU: recupere o mesmo lançamento antes de registrar mais unidades nele.')
     : '';
   status(`${transientStatus?'Falha temporária de comunicação com o Supabase. ':''}${error.message}${hint}${detail}`,'error');
   if(!synchronized)render(t,item);
   return false;
  }finally{endOperation();}
 }
 function controls(){
  if(el('packingAuditControls'))return;
  const host=document.createElement('div');host.id='packingAuditControls';host.innerHTML=`<p id="packingDetectedMethod" role="status">Digite o SKU de 5 dígitos ou bipe o código completo.</p><label>Leitura<select id="packingQuantityMode"><option value="UNITARIA">Bipagem contínua · 1 unidade por bipe</option><option value="MANUAL">Ajuste manual</option></select></label><label class="packing-manual-option">Como lançar a quantidade<select id="packingEntryMode"><option value="TOTAL">Definir o total físico deste SKU na caixa</option><option value="ADICIONAL">Acrescentar ao total já registrado</option></select></label><small class="packing-manual-option">O ajuste do total físico substitui o valor anterior do SKU e fica no histórico.</small><small>Origem detectada automaticamente: código completo (mais de 5 dígitos) = bipagem; SKU de 5 dígitos = digitação.</small><button type="button" class="secondary-button" id="packingRetry" hidden>Tentar novamente a operação</button><button type="button" class="secondary-button" id="packingCancelPending" hidden>Verificar e liberar operação pendente</button>`;
  el('transferScanInput').before(host);
  const warning=document.createElement('p');
  warning.id='packingPendingWarning';warning.setAttribute('role','alert');
  warning.className='inline-status warning';
  warning.hidden=true;
  el('packingRetry').before(warning);
  const guidance=document.createElement('p');
  guidance.id='packingQuantityGuidance';
  guidance.setAttribute('role','status');
  guidance.className='inline-status';
  guidance.hidden=true;
  el('transferQuantityInput').insertAdjacentElement('afterend',guidance);
  el('transferQuantityInput').addEventListener('input',()=>updateQuantityGuidance());
  el('packingEntryMode').addEventListener('change',updateQuantityGuidance);
  el('packingQuantityMode').addEventListener('change',()=>{updateQuantityGuidance();updateActionButtons();el('transferScanInput').focus();});
  el('transferScanInput').addEventListener('input',()=>{const raw=el('transferScanInput').value;el('packingDetectedMethod').textContent=raw?`Entrada identificada: ${method(raw)==='MODO_SCANNER'?'bipagem — código completo':'digitação — SKU de 5 dígitos'}.`:'Digite o SKU de 5 dígitos ou bipe o código completo.';});
  window.addEventListener('online',reconcileOnResume);
  document.addEventListener('visibilitychange',reconcileOnResume);
  el('packingCancelPending').onclick=async()=>{
   const request=pendingSafe();
   if(!request)return;
   const qty=request.p_action?.quantity;
   const label=qty!==undefined?' de '+qty+' unidade(s)':'';
   if(!window.confirm('Verificar e liberar a operação pendente'+label+'? O servidor confirmará se ela já foi registrada. Caso não tenha sido, o identificador será cancelado com auditoria e nenhuma quantidade será adicionada. Confira os produtos físicos antes de lançar novamente.'))return;
   if(!beginOperation())return;
   const captured=scope();
   try{
    const response=await gateway.cancelPending();
    if(scope()!==captured)return;
    if(response.event)accept({event:response.event,transfer:response.transfer,item:response.item});
    if(response.status==='confirmed'){
     status('A operação anterior JÁ ESTAVA CONFIRMADA no servidor. Nenhuma quantidade foi somada novamente. Confira o item atualizado antes de continuar.','success');
    }else{
     status('Operação pendente cancelada com segurança e registrada na auditoria. Nenhuma quantidade foi somada. Confira a quantidade física e bipe novamente o produto, se necessário.','success');
    }
    refresh();
   }catch(error){
    status('Não foi possível validar ou liberar a operação pendente: '+error.message+'. Nenhuma quantidade foi alterada.','error');
    render(active,selected);
   }finally{endOperation();}
  };
  el('packingRetry').onclick=async()=>{
   if(!beginOperation())return;
   try{
    const request=gateway.pending();
    const result=await gateway.retry();
    if(result.stale)return;
    if(result.cancelled){
     status('A operação pendente foi cancelada pelo servidor sem lançar quantidades. Confira a quantidade física e registre novamente somente se necessário.','warning');
     refresh();return;
    }
    accept(result.data);
    status('Operação anterior confirmada ou recuperada. Confira o saldo atualizado antes de informar uma nova quantidade.','success');
    refresh();
    el('transferQuantityInput').value='';
    el('transferScanInput').value=request.p_action.operation==='LEITURA_SKU'?result.data.event.sku:'';
    lastCode=request.p_action.operation==='LEITURA_SKU'?`${scope()}:${result.data.event.item_id}:${result.data.event.sku}`:'';
    el('transferScanInput').focus();
   }catch(error){
    status(error.message,'error');render(active,selected);
   }finally{endOperation();}
  };
 }
 function updateQuantityGuidance(){
  const guide=el('packingQuantityGuidance');
  if(!guide)return;
  const t=active,item=selected,manual=el('packingQuantityMode')?.value!=='UNITARIA';
  el('packingAuditControls').classList.toggle('packing-continuous',!manual);
  if(!t||!item||!manual){guide.hidden=true;return;}
  const current=Number(item.packedQty||0),target=Number(item.separatedQty||0);
  if(!Number.isFinite(current)||!Number.isFinite(target)){guide.hidden=true;return;}
  const remaining=Math.max(0,target-current);
  const raw=el('transferQuantityInput')?.value.trim()||'';
  const requested=raw===''?null:Number(raw);
  const replaceTotal=el('packingEntryMode')?.value!=='ADICIONAL';
  const projected=requested!==null&&Number.isInteger(requested)&&requested>=0?(replaceTotal?requested:current+requested):null;
  guide.hidden=false;
  const label=quantityLabel(item);
  guide.textContent=(replaceTotal?'TOTAL FÍSICO informado:':'Quantidade ADICIONAL (não total):')+
    ' já na caixa '+current+' '+label+', separado '+target+', restante '+remaining+'.'+
    (projected===null?' Informe a quantidade física.':' Com '+requested+' informado, o total gravado será '+projected+'.')+
    (projected!==null&&projected!==target?' Diferença de '+(projected-target)+' registrada na auditoria.':'');
 }
 function render(t,item){
  active=t;selected=item;controls();
  const outbound=t&&t.flowType!=='CONFERENCIA_XML';const montage=outbound&&['SEPARACAO_CONCLUIDA','EM_LACRE','EM_MONTAGEM_CAIXA','CORRECAO_SOLICITADA','EM_CORRECAO'].includes(t.status);
  el('packingAuditControls').hidden=!montage;
  if(el('packingEntryMode')) el('packingEntryMode').disabled=Boolean(pendingSafe(selected?.id));
  const pendingOperation=pendingSafe();
  el('packingRetry').hidden=!pendingOperation;
  el('packingCancelPending').hidden=!pendingOperation;
  const pendingWarning=el('packingPendingWarning');
  if(pendingWarning){
   pendingWarning.hidden=!montage||!pendingOperation;
   if(pendingOperation){
    const action=pendingOperation.p_action||{};
    const description=action.operation==='LEITURA_UNITARIA'?'leitura unitária':action.operation==='QUANTIDADE_MANUAL'?'registro de quantidade':action.operation==='LEITURA_SKU'?'leitura de SKU':'operação de montagem';
    const pendingCode=String(action.raw_code||action.sku||'').trim();
    const pendingQty=action.quantity===undefined?'':String(action.quantity);
    const pendingDetails=[pendingCode?'Código da operação pendente: '+pendingCode:'',pendingQty?'Quantidade pendente: '+pendingQty:''].filter(Boolean).join(' · ');
    const sameItem=String(pendingOperation.p_item_id||'')===String(item?.id||'');
    pendingWarning.textContent='Sincronização pendente: '+description+(pendingDetails?' · '+pendingDetails:'')+'. '+(sameItem?'Aguarde a confirmação deste SKU antes de lançar mais unidades nele. ':'Outros SKUs podem continuar sendo separados. ')+'A operação mantém o identificador original e não será somada duas vezes. Finalize somente após reconciliar as pendências.';
   }
  }
  updateQuantityGuidance();updateActionButtons();
  let panel=el('packingItemAudit');if(!panel){panel=document.createElement('div');panel.id='packingItemAudit';panel.className='current-item-card packing-item-audit';el('transferCurrentItem').after(panel);}
  panel.hidden=!outbound||!item;if(panel.hidden)return;
  const r=reconcilePacking(item,events());
  panel.innerHTML=`<strong>Origem da quantidade</strong><p>Solicitado: ${h(value(r.expected))} · Separado: ${h(value(r.separated))} · Na caixa: ${h(value(r.packed))} ${h(r.unit)}</p><p>Leituras do SKU: ${r.codeReads} · Unidades por leitura unitária: ${r.unitary} · Quantidade manual líquida: ${r.manual} · Sem rastreio: ${r.untracked}</p><p>${h(loaded&&loadedTransfer===t.id?r.status:'Histórico ainda não confirmado')}</p><button type="button" class="secondary-button" id="packingItemHistory">Ver histórico</button>`;
  el('packingItemHistory').onclick=()=>showHistory(item);
 }
 function showHistory(item){
  const history=events().filter(e=>e.item_id===item.id).sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at))||String(a.id).localeCompare(String(b.id)));
  const dialog=document.createElement('dialog');dialog.style.maxWidth='95vw';dialog.innerHTML=`<h3>Histórico — SKU ${h(item.sku)}</h3><p>Somente eventos gravados. Registros legados não comprovam a origem das quantidades. Modo scanner não comprova leitor físico.</p><div style="overflow:auto"><table><thead><tr>${['Hora do servidor','Usuário','Operação','Método','Leituras SKU','Quantidade (UN)','Antes','Depois','Motivo','ID'].map(s=>`<th>${s}</th>`).join('')}</tr></thead><tbody>${history.map(e=>`<tr>${[e.created_at,e.user_name,e.event_type,`${e.code_method||"LEGADO NÃO VALIDADO"} / ${e.quantity_method||"NÃO REGISTRADO"}`,historyReads(e),historyQuantity(e),e.quantity_before,e.quantity_after,e.observation,e.id].map(s=>`<td>${h(String(s??''))}</td>`).join('')}</tr>`).join('')||'<tr><td colspan="10">Origem da conferência não rastreada. Nenhum evento auditado disponível.</td></tr>'}</tbody></table></div><button type="button">Fechar</button>`;
  document.body.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();dialog.showModal();
 }
 function report(t){
  const r=packingAuditReport(items(t.id),events());const data=packingAuditExport(t,r);
  el('transferFinalReportSummary').innerHTML=`<p><strong>${h(loaded&&loadedTransfer===t.id?r.label:'HISTÓRICO NÃO CONFIRMADO')}</strong></p>`+[['Caixas finais',Number(t.totalBoxes ?? t.finalBoxCount ?? 0)],['Solicitado',r.totals.expected],['Separado',r.totals.separated],['Registrado na caixa',r.totals.packed],['Leitura unitária',r.totals.unitary],['Manual líquido',r.totals.manual],['Sem rastreio',r.totals.untracked],['Leituras SKU',r.totals.codeReads],['Ajustes (líquido)',r.totals.adjustments],['Faltante',r.totals.missing],['Excedente',r.totals.excess],['Operações de ajuste',r.totals.adjustmentCount],['Itens extras',r.rows.filter(x=>x.item.isExtra&&x.packed>0).length],['SKUs com divergência',r.rows.filter(x=>x.broken||x.difference!==0||(x.item.isExtra&&x.packed>0)).length]].map(([label,v])=>`<div><span>${h(label)}</span><strong>${h(value(v))}</strong></div>`).join('');
  const columns=[['SKU',x=>x.item.sku],['Produto',x=>x.item.description],['Localização',x=>x.item.addressCode||x.item.suggestedLocation||'—'],['Prevista',x=>x.item.requestedQty],['Unidade',x=>x.item.unit],['UN/CX',x=>x.item.unitsPerBox||'—'],['Total previsto',x=>x.expected],['Bipado unitário',x=>x.unitary],['Digitado líquido',x=>x.manual],['Ajustes',x=>x.adjustments],['Sem rastreio',x=>x.untracked],['Na caixa',x=>x.packed],['Diferença',x=>x.difference],['Status',x=>x.status]];
  const table=rows=>`<div class="table-wrap packing-audit-table"><table><thead><tr>${columns.map(([label])=>`<th>${label}</th>`).join('')}<th>Histórico</th></tr></thead><tbody>${rows.map(row=>`<tr>${columns.map(([label,get])=>`<td style="mso-number-format:&#39;\\@&#39;" data-label="${h(label)}">${h(value(get(row)))}</td>`).join('')}<td><button class="secondary-button" data-packing-history="${h(row.item.id)}">Ver histórico</button></td></tr>`).join('')}</tbody></table></div>`;
  el('transferFinalReportDetails').innerHTML=`<p>Quantidades líquidas. Ajustes são informativos e já estão descontados da composição. Não somar novamente. Captura em modo scanner é declarada.</p><div class="button-row"><button class="secondary-button" data-audit-export="json">Histórico JSON</button><button class="secondary-button" data-audit-export="csv">Relatório CSV</button><button class="secondary-button" data-audit-export="xls">Relatório Excel</button><button class="secondary-button" data-audit-export="pdf">Imprimir / PDF</button></div><h4>Resultado por SKU</h4>${table(r.rows.filter(x=>!x.item.isExtra))}<h4>Itens extras — quantidade registrada</h4>${table(r.rows.filter(x=>x.item.isExtra))}`;
  el('transferFinalReportDetails').querySelectorAll('[data-packing-history]').forEach(button=>button.onclick=()=>showHistory(items(t.id).find(x=>x.id===button.dataset.packingHistory)));
  const metadata=document.createElement('p');metadata.textContent=`Responsável: ${t.responsibleName||'Não registrado'} · Início da montagem: ${t.packingStartedAt||'Não registrado'} · Fim: ${t.packingFinishedAt||'Não registrado'}`;el('transferFinalReportSummary').prepend(metadata);
  const historyTable='<h3>Histórico de operações</h3><table><thead><tr>'+['Data do servidor','Responsável','SKU','Operação','Método código','Método quantidade','Leituras SKU','Quantidade (UN)','Antes','Depois','Motivo','ID'].map(s=>'<th>'+s+'</th>').join('')+'</tr></thead><tbody>'+data.history.map(e=>'<tr>'+[e.created_at,e.user_name,e.sku,e.event_type,e.code_method,e.quantity_method,historyReads(e),historyQuantity(e),e.quantity_before,e.quantity_after,e.observation,e.id].map(v=>'<td>'+h(String(v??''))+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  const exportHtml=()=>'<html><meta charset="utf-8"><style>table{border-collapse:collapse;width:100%;font:9px Arial}td,th{border:1px solid #ccc;padding:4px}button{display:none}@page{size:landscape}body{font-family:Arial}</style><body><h2>'+h(t.code)+'</h2>'+el('transferFinalReportSummary').innerHTML+el('transferFinalReportDetails').querySelectorAll('.table-wrap')[0].outerHTML+el('transferFinalReportDetails').querySelectorAll('.table-wrap')[1].outerHTML+historyTable+'</body></html>';
  el('transferFinalReportDetails').querySelectorAll('[data-audit-export]').forEach(button=>button.onclick=()=>{
   if(!loaded||loadedTransfer!==t.id){status('O histórico não foi confirmado. Abra novamente a transferência antes de exportar.','error');return;}
   const format=button.dataset.auditExport;if(format==='pdf'){const frame=document.createElement('iframe');frame.style.cssText='position:fixed;width:1px;height:1px;opacity:0';frame.title='Relatório de auditoria para impressão';frame.onload=()=>{frame.contentWindow.print();setTimeout(()=>frame.remove(),60000);};frame.srcdoc=exportHtml();document.body.append(frame);return;}
   let content=JSON.stringify(data,null,2),type='application/json';
   if(format==='csv'){const records=[...data.items.map(x=>({section:'SKU',...x})),...data.history.map(x=>({section:'HISTORICO',...x,payload:JSON.stringify(x.payload)})),{section:'RESUMO',...data.summary}];const keys=[...new Set(records.flatMap(Object.keys))];const safe=x=>typeof x==='string'&&/^[=+@-]/.test(x)?String.fromCharCode(39)+x:x;const quote=x=>'"'+String(safe(x)??'').replaceAll('"','""')+'"';content='\uFEFF'+[keys,...records.map(row=>keys.map(k=>row[k]))].map(row=>row.map(quote).join(';')).join('\r\n');type='text/csv';}
   if(format==='xls'){content=exportHtml();type='application/vnd.ms-excel';}
   const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a');a.href=url;a.download=`auditoria-${t.code||t.id}.${format}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
 }
 return {history,render,report,perform,pending:pendingSafe,method,scanProof:(item,raw)=>{
   const matched=Boolean(item&&lastCode===`${scope()}:${item.id}:${item.sku}`&&String(raw).trim()===String(item.sku));
   const captured=matched?lastScanRaw:String(raw||'');
   const codeMethod=method(captured);
   return {rawCode:captured,codeMethod,codeRead:matched&&codeMethod==='MODO_SCANNER'};
  },codeReadRequired:(item,raw)=>lastCode!==`${scope()}:${item.id}:${raw}`,
  locate(t,item,raw){
   if(operationInFlight)return Promise.resolve(false);
   if(el('packingQuantityMode')?.value==='UNITARIA'){
    if(method(raw)!=='MODO_SCANNER'){status('Para registrar uma unidade por leitura, bipe o código completo do produto.','error');return Promise.resolve(false);}
    const captured=scope();const action={operation:'LEITURA_UNITARIA',quantity:1,raw_code:raw,code_method:method(raw)};
    queue=queue.then(async()=>{if(scope()!==captured)return false;const ok=await perform(t,items(t.id).find(x=>x.id===item.id),action);if(ok)playScanSound();return ok;});return queue;
   }
   // Locating an item is read-only. The subsequent quantity confirmation
   // persists the barcode proof, quantity and audit event in ONE transaction.
   const codeMethod=method(raw);
   lastCode=`${scope()}:${item.id}:${item.sku}`;
   lastScanRaw=String(raw||'').trim();
   selected=item;
   status('SKU '+item.sku+' localizado. Informe a quantidade para confirmar em uma única operação no servidor.','success');
   if(codeMethod==='MODO_SCANNER')playScanSound();
   if(pendingSafe(item?.id))status('Este SKU possui uma operação pendente. Confirme-a antes de registrar mais unidades do mesmo produto.','warning');
   return Promise.resolve(true);
  }
 };
}
