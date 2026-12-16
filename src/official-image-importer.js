/** Controlled official-catalog image importer. No secrets or privileged keys in browser. */
const officialHosts=new Set(['www.eudora.com.br','www.boticario.com.br','www.ouiparis.com','www.quemdisseberenice.com.br']);
export function mountOfficialImageImporter({root,client,getUser}){
 if(!root||root.dataset.imageImporterMounted)return;
 root.dataset.imageImporterMounted='1';
 const section=document.createElement('details');
 section.style.cssText='margin-top:16px;padding:12px;border:1px solid var(--border,#bbb);border-radius:10px';
 section.innerHTML='<summary style="cursor:pointer;font-weight:600">Imagens oficiais — importar por SKU</summary><p style="margin:8px 0">Informe uma linha por produto: código;URL oficial do produto. Até 25 por lote. Apenas códigos confirmados são gravados.</p><textarea rows="5" style="width:100%;box-sizing:border-box" placeholder="88748;https://www.eudora.com.br/produto/..."></textarea><div style="display:flex;gap:8px;align-items:center;margin-top:8px"><button type="button" class="secondary-button">Validar e importar</button><span role="status" aria-live="polite"></span></div>';
 root.append(section);
 const button=section.querySelector('button'),status=section.querySelector('[role=status]'),textarea=section.querySelector('textarea');
 button.addEventListener('click',async()=>{
  const user=getUser();
  if(!user||!['ADMINISTRADOR','SUPERVISOR'].includes(user.role)){status.textContent='Somente administrador ou supervisor.';return;}
  const lines=textarea.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(!lines.length){status.textContent='Informe códigos e links oficiais.';return;}
  if(lines.length>25){status.textContent='Limite de 25 produtos por lote.';return;}
  const candidates=[];
  for(const line of lines){
   const sep=line.indexOf(';');if(sep<0){status.textContent='Formato: código;URL oficial.';return;}
   const sku=line.slice(0,sep).trim(),url=line.slice(sep+1).trim();
   let parsed;try{parsed=new URL(url);}catch{status.textContent='URL inválida: '+sku;return;}
   if(!/^[BEQO]?\d{4,7}$/i.test(sku)||parsed.protocol!=='https:'||!officialHosts.has(parsed.hostname)){status.textContent='Código ou domínio inválido: '+sku;return;}
   candidates.push({sku,product_url:parsed.href});
  }
  button.disabled=true;status.textContent='Validando no catálogo oficial…';
  try{
   const {data,error}=await client().functions.invoke('wms-import-official-images',{body:{candidates}});
   if(error)throw error;
   const results=data?.results||[];
   const inserted=results.filter(x=>x.status==='inserted').length;
   const skipped=results.filter(x=>x.status==='skipped');
   status.textContent=inserted+' imagens importadas; '+results.filter(x=>x.status==='already_exists').length+' já existentes; '+skipped.length+' não validadas.'+(skipped.length?' Motivos: '+skipped.slice(0,3).map(x=>x.sku+': '+x.reason).join(' | '):'');
  }catch(error){status.textContent='Falha na importação: '+(error?.message||String(error));}
  finally{button.disabled=false;}
 });
}
