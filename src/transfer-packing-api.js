/* global AbortController */
// Persist the exact request before sending. An uncertain acknowledgement must
// be retried with the same action UUID, never reconstructed from form values.
export function createPackingGateway({client,storage,scope,uuid=()=>crypto.randomUUID(),writeDeadlineMs=35000,readDeadlineMs=20000}){
 const key=()=>`wms:packing:${scope()}`;let busy=false;
 const exclusive=async work=>{if(busy)throw new Error('Aguarde a confirmação da operação anterior.');busy=true;try{return await work();}finally{busy=false;}};
 const rejected=code=>['40001','42501','22023','P0001','23514'].includes(code);
 // A quantity with uncertain confirmation locks only its own item, not
 // every other SKU in the transfer. Legacy single-pending requests remain readable.
 const indexKey=()=>key()+':pending-items';
 const itemKey=id=>key()+':item:'+encodeURIComponent(String(id||''));
 const itemIds=()=>{try{return JSON.parse(storage.getItem(indexKey())||'[]');}catch{return [];}};
 const read=k=>{try{const raw=storage.getItem(k);return raw?JSON.parse(raw):null;}catch{return null;}};
 const pendingForItem=id=>{
  const legacy=read(key());
  if(legacy&&String(legacy.p_item_id||'')===String(id||''))return legacy;
  return read(itemKey(id));
 };
 const pending=()=>read(key())||itemIds().map(id=>read(itemKey(id))).find(Boolean)||null;
 const remember=request=>{
  const id=String(request.p_item_id||'');
  if(!id){storage.setItem(key(),JSON.stringify(request));return;}
  storage.setItem(itemKey(id),JSON.stringify(request));
  const ids=itemIds();
  if(!ids.includes(id))storage.setItem(indexKey(),JSON.stringify([...ids,id]));
 };
 const forget=request=>{
  if(!request)return;
  const legacy=read(key());
  if(legacy?.p_action_id===request.p_action_id)storage.removeItem(key());
  const id=String(request.p_item_id||'');
  if(read(itemKey(id))?.p_action_id===request.p_action_id){
   storage.removeItem(itemKey(id));
   storage.setItem(indexKey(),JSON.stringify(itemIds().filter(value=>value!==id)));
  }
 };
 const transient=(error)=>{
  const message=String(error?.message||error?.details||error||'').toLowerCase();
  const status=Number(error?.status||0);
  return [408,429,500,502,503,504].includes(status) ||
   /timeout|timed out|failed to fetch|networkerror|load failed|fetch failed|gateway|temporar(?:y|i)|connection|abort/.test(message);
 };
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
// Every network operation has a finite client-side wait, including recovery reads.
// The timeout is not a rollback: keep the original action ID until confirmed.
 async function bounded(query,ms){
  const controller=typeof AbortController==='function'?new AbortController():null;
  let timer;
  try{
   const deadline=new Promise((_,reject)=>{
    timer=setTimeout(()=>{
     const error=Object.assign(new Error('Tempo limite ao consultar o servidor. Operação preservada para recuperação.'),{name:'AbortError'});
     reject(error);controller?.abort();
    },ms);
   });
   const request=controller&&typeof query?.abortSignal==='function'?query.abortSignal(controller.signal):query;
   return await Promise.race([Promise.resolve(request),deadline]);
  }finally{clearTimeout(timer);}
 }

 const sameJson=(left,right)=>{
  const canonical=value=>{
   if(Array.isArray(value))return value.map(canonical);
   if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
   return value;
  };
  return JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
 };
 async function recoverConfirmed(request,scopeAtSend=scope()){
  // An HTTP 504 can lose the reply even after the database COMMIT.
  // Check the immutable audited event before attempting a new RPC.
  if(typeof client.from!=='function')return null;
  try{
   const response=await bounded(client.from('wms_transfer_events').select('*')
    .eq('warehouse_code',request.p_warehouse).eq('transfer_id',request.p_transfer_id)
    .eq('action_id',request.p_action_id).maybeSingle(),readDeadlineMs);
   if(scope()!==scopeAtSend||response.error||!response.data)return null;
   const event=response.data;
   const payload=typeof event.payload==='string'?JSON.parse(event.payload):event.payload||{};
   if(!sameJson(payload.request,request.p_action)||
      String(payload.requested_item_id||'')!==String(request.p_item_id||''))
    throw Object.assign(new Error('A operação auditada não corresponde à solicitação pendente. Solicite suporte antes de prosseguir.'),{code:'PENDING_MISMATCH'});
   if(event.event_type==='OPERACAO_DESCARTADA'){
    forget(request);
    return {cancelled:true,data:{event},recoveredFromHistory:true,stale:false};
   }
   const [transferResult,itemResult]=await Promise.all([
    bounded(client.from('wms_transfers').select('*').eq('id',request.p_transfer_id).eq('warehouse_code',request.p_warehouse).maybeSingle(),readDeadlineMs),
    request.p_item_id?bounded(client.from('wms_transfer_items').select('*').eq('id',request.p_item_id).eq('transfer_id',request.p_transfer_id).eq('warehouse_code',request.p_warehouse).maybeSingle(),readDeadlineMs):Promise.resolve({data:null})
   ]);
   if(scope()!==scopeAtSend||transferResult.error||!transferResult.data||itemResult.error||(request.p_item_id&&!itemResult.data))return null;
   const outstanding=pendingForItem(request.p_item_id);
   if(!outstanding||outstanding.p_action_id!==request.p_action_id)return null;
   forget(request);
   return {data:{event,transfer:transferResult.data,item:itemResult.data,replayed:true},recovered:true,recoveredFromHistory:true,stale:false};
  }catch(error){
   if(error?.code==='PENDING_MISMATCH')throw error;
   return null; // Network/read failure: preserve pending UUID, never guess success.
  }
 }
 async function send(request,scopeAtSend){
  if(scope()!==scopeAtSend)return {stale:true};
   // A 504 may occur after COMMIT. Never issue a fresh action id on retry.
   // Retry the exact original payload once; the server returns the existing
   // action by UUID if the first attempt committed.
   let result,lastError;
   for(let attempt=0;attempt<2;attempt++){
    try{
     // Bound the wait in the browser; the server may still complete after
     // abort, so the UUID remains pending until audited reconciliation.
     result=await bounded(client.rpc('apply_wms_packing_action',request),writeDeadlineMs);
     if(result?.error){
      const failure=Object.assign(new Error(result.error.message||'Erro ao confirmar a bipagem.'),{
       code:result.error.code,status:result.status||result.error.status
      });
      throw failure;
     }
     if(!result?.data)throw new Error('Sem confirmação do servidor. Tente novamente a mesma operação.');
     if(result.data.event?.event_type==='OPERACAO_DESCARTADA'){
      if(scope()===scopeAtSend)forget(request);
      return {cancelled:true,data:result.data,stale:scope()!==scopeAtSend};
     }
     if(scope()===scopeAtSend)forget(request);
     return {data:result.data,stale:scope()!==scopeAtSend,recovered:attempt>0};
    }catch(error){
     lastError=error;
     // A known rollback must clear ONLY the exact request that was rejected.
     if(rejected(error.code)){
      if(scope()===scopeAtSend)forget(request);
      break;
     }
     // A 504 can arrive after ~125 seconds. Do not immediately start another
     // long-running write; check the audited event and keep the UUID pending.
     if(attempt===1||!transient(error)||Number(error?.status)===504||/abort/i.test(String(error?.name||'')+' '+String(error?.message||'')))break;
     const confirmed=await recoverConfirmed(request,scopeAtSend);
     if(confirmed)return confirmed;
     await pause(900);
     if(scope()!==scopeAtSend)return {stale:true};
    }
   }
   if(transient(lastError)){
    const confirmed=await recoverConfirmed(request,scopeAtSend);
    if(confirmed)return {...confirmed,stale:scope()!==scopeAtSend};
   }
   throw lastError;
 }
 return {pending,pendingForItem,isBusy:()=>busy,
  async perform({transferId,itemId,warehouse,revision,action}){
   return exclusive(async()=>{
   const captured=scope();
   const previous=pendingForItem(itemId);
   if(previous){
    // Never send the newly typed quantity while the preceding action is unresolved.
    // Retry the original UUID and refresh the current item before accepting another action.
    try{
     const recovered=await recoverConfirmed(previous,captured)||await send(previous,captured);
     return {...recovered,recoveredPending:true};
    }catch(error){
     if(rejected(error.code)){
      throw new Error('A operação anterior foi recusada pelo servidor e não foi repetida. Atualize o item e confirme novamente a quantidade atual.',{cause:error});
     }
     throw new Error('A operação anterior ainda está sem confirmação. Utilize Tentar novamente a operação antes de lançar outra quantidade.',{cause:error});
    }
   }
   const request={p_transfer_id:transferId,p_item_id:itemId||'',p_warehouse:warehouse,p_action_id:uuid(),p_expected_revision:revision??0,p_action:action};
   remember(request);return send(request,captured);
   });
  },
  async reconcile(){return exclusive(async()=>{const captured=scope(),request=pending();return request?recoverConfirmed(request,captured):null;});},
  async retry(){return exclusive(async()=>{const captured=scope(),request=pending();if(!request)throw new Error('Nenhuma operação pendente.');
   const confirmed=await recoverConfirmed(request,captured);
   return confirmed||send(request,captured);
  });},
  async cancelPending(){return exclusive(async()=>{
   const captured=scope();
   const request=pending();
   if(!request)throw new Error('Nenhuma operação pendente para verificar.');
   if(typeof client.rpc!=='function')throw new Error('Servidor indisponível para validar a operação.');
   const response=await bounded(client.rpc('cancel_wms_pending_packing_action',{
    p_transfer_id:request.p_transfer_id,p_warehouse:request.p_warehouse,
    p_action_id:request.p_action_id,p_item_id:request.p_item_id||'',
    p_action:request.p_action
   }),writeDeadlineMs);
   if(response?.error)throw Object.assign(new Error(response.error.message||'Falha ao verificar lançamento pendente.'),{code:response.error.code,status:response.status});
   const result=response?.data;
   if(!result||!['confirmed','cancelled'].includes(result.status))
    throw new Error('O servidor não confirmou o resultado. Operação preservada; não registre a quantidade novamente.');
   if(scope()!==captured||pendingForItem(request.p_item_id)?.p_action_id!==request.p_action_id)throw new Error('A operação pendente mudou. Atualize a tela.');
   if(result.status==='confirmed'&&typeof client.from==='function'&&request.p_item_id){
    const itemResponse=await bounded(client.from('wms_transfer_items').select('*')
      .eq('id',request.p_item_id).eq('transfer_id',request.p_transfer_id)
      .eq('warehouse_code',request.p_warehouse).maybeSingle(),readDeadlineMs);
    if(itemResponse.error||!itemResponse.data)
     throw new Error('Lançamento confirmado, mas não foi possível atualizar o item. Atualize a página.');
    result.item=itemResponse.data;
   }
   if(scope()!==captured)throw new Error('A transferência mudou. Abra novamente para verificar a operação.');
   forget(request);
   return result;
  });},
  discardRejected(code,itemId){
   // Never discard the first pending SKU just because another SKU was rejected.
   if(!rejected(code))throw new Error('Resultado incerto. Repita a operação com o mesmo identificador.');
   if(itemId!==undefined)forget(pendingForItem(itemId));
  }
 };
}

export async function loadPackingHistory(client,transferId,warehouse){
 const events=[];const size=500;
 for(let offset=0;;offset+=size){
  const {data,error}=await client.from('wms_transfer_events').select('*').eq('transfer_id',transferId).eq('warehouse_code',warehouse).order('created_at').order('id').range(offset,offset+size-1);
  if(error)throw error;events.push(...data);if(data.length<size)return events;
 }
}
