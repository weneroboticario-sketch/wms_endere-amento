// Estado operacional imutável da Ambientação Inteligente. Não movimenta estoques.
import {createAmbientacaoPlan,normalizeGuide} from "./ambientacao-domain.js";
export const STEP_ORDER=["PENDENTE","SEPARADO","ORGANIZADO","CONFERIDO","APROVADO"];
const clean=s=>String(s??"").trim();
const number=v=>Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):null;
export function planKey(row){
 return [row.guia,row.cenario,row.modulo,row.prateleira,row.posicao,row.sku].map(clean).join("|");
}
export function combineAmbientacaoGuides(current,previous=[],balances={}){
 if(!Array.isArray(current)||!current.length)throw new Error("Importe ao menos um guia novo.");
 const result=[],names=new Set();
 for(const entry of current){
  const guide=normalizeGuide(entry.guide);
  const identity=guide.nome+"|"+guide.cenario;
  if(names.has(identity))throw new Error("A mesma categoria/cenário foi importada duas vezes: "+guide.nome+".");
  names.add(identity);
  const old=previous.find(p=>p.guide?.nome===guide.nome&&p.guide?.cenario===guide.cenario)?.guide||null;
  for(const row of createAmbientacaoPlan(guide,old,balances)){
   const item={...row,guia:guide.nome,ciclo:guide.versao,cenario:guide.cenario,
    responsabilidade:"",status:"PENDENTE",separado:0,organizado:0,conferido:0,approvedBy:null,
    exceptionReason:"",evidence:[],events:[]};
   item.id=planKey(item);
   result.push(item);
  }
 }
 result.sort((a,b)=>["guia","modulo","prateleira","posicao","sku"].map(k=>a[k].localeCompare(b[k],"pt-BR",{numeric:true})).find(x=>x!==0)||0);
 // Um SKU pode aparecer em várias posições e guias. O saldo CAPTAÇÃO é único
 // por VD, nunca pode ser prometido integralmente em cada ocorrência.
 const allocated=new Map();
 for(const row of result){
  if(row.mudanca==="RETIRAR"||row.retirada==null)continue;
  const total=balances[row.sku]?.captacao;
  if(total==null)continue;
  const available=Math.max(0,Number(total)- (allocated.get(row.sku)||0));
  const quantity=Math.min(row.retirada,available);
  allocated.set(row.sku,(allocated.get(row.sku)||0)+quantity);
  row.retirada=quantity;
  if(row.faltante>quantity&&row.excecao==null)row.excecao="SALDO_COMPARTILHADO_INSUFICIENTE";
 }
 return result;
}

/** Recalculate pending rows without reusing the same CAPTAÇÃO units in multiple
 * positions or replacing a previously verified balance when no fresh query ran.
 * Never changes completed or approved execution records.
 */
export function refreshAmbientacaoBalances(rows,balances={}){
 const allocated=new Map();
 return rows.map(row=>{
  if(row.status!=="PENDENTE")return row;
  const fresh=Object.prototype.hasOwnProperty.call(balances,row.sku)?balances[row.sku]:null;
  const captacao=fresh?fresh.captacao:row.captacao;
  const loja=fresh?fresh.loja:row.loja;
  const faltante=row.mudanca==="RETIRAR"?0:row.exposto==null?null:Math.max(0,row.capacidade-row.exposto);
  const available=captacao==null?null:Math.max(0,Number(captacao)-(allocated.get(row.sku)||0));
  const retirada=row.mudanca==="RETIRAR"?0:available==null||faltante==null?null:Math.min(faltante,available);
  if(retirada!==null)allocated.set(row.sku,(allocated.get(row.sku)||0)+retirada);
  const excecao=row.mudanca==="RETIRAR"?null
   :row.requerComposicao?"COMBO_SEM_COMPOSICAO"
   :row.exposto!=null&&row.exposto>row.capacidade?"EXCESSO_CONFIRMADO"
   :row.exposto==null?"EXPOSICAO_NAO_CONFERIDA"
   :captacao==null?"SALDO_NAO_CONFERIDO"
   :captacao<faltante?"SALDO_INSUFICIENTE"
   :available<faltante?"SALDO_COMPARTILHADO_INSUFICIENTE":null;
  return {...row,faltante,captacao,loja,retirada,excecao};
 });
}

export function actionAllowed(row,action,role){
 const permitted=["ADMINISTRADOR","SUPERVISOR","OPERADOR","ATENDENTE"];
 if(!permitted.includes(role))return false;
 if(action==="RESOLVER")return ["ADMINISTRADOR","SUPERVISOR"].includes(role)&&row.status==="EXCECAO";
 if(action==="REMOVER")return row.mudanca==="RETIRAR"&&row.status==="PENDENTE";
 if(action==="VERIFICAR")return row.mudanca!=="RETIRAR"&&row.status==="PENDENTE"&&row.faltante===0&&row.excecao===null;
 if(action==="APROVAR")return ["ADMINISTRADOR","SUPERVISOR"].includes(role)&&row.status==="CONFERIDO";
 if(action==="EXCECAO")return row.status!=="APROVADO";
 if(action==="ATRIBUIR")return ["ADMINISTRADOR","SUPERVISOR"].includes(role)&&row.status!=="APROVADO";
 if(action==="SEPARAR")return ["ADMINISTRADOR","SUPERVISOR","OPERADOR"].includes(role)&&row.status==="PENDENTE";
 if(action==="ORGANIZAR")return row.status==="SEPARADO";
 if(action==="CONFERIR")return ["ADMINISTRADOR","SUPERVISOR","OPERADOR"].includes(role)&&row.status==="ORGANIZADO";
 return false;
}
export function applyAmbientacaoAction(row,action,{userId,role,operationId,scan,amount,position,reason,assignee,at}={}){
 if(!row||!row.id)throw new Error("Selecione uma posição válida.");
 if(!operationId)throw new Error("Identificador da operação obrigatório.");
 if(row.events?.some(event=>event.id===operationId))return row; // idempotência local
 if(!actionAllowed(row,action,role))throw new Error("Ação não autorizada ou etapa fora de ordem.");
 const result={...row,events:[...(row.events||[])]};
 if(action==="SEPARAR"){
  if(row.mudanca==="RETIRAR")throw new Error("Produto a retirar da exposição não gera coleta na CAPTAÇÃO.");
  if(row.excecao||row.retirada==null)throw new Error("Confirme exposição física e saldo antes da coleta.");
  if(clean(scan).toUpperCase()!==clean(row.sku).toUpperCase())throw new Error("Bipagem diferente do SKU solicitado.");
  const qty=number(amount);
  if(qty===null||qty<1||qty>row.retirada)throw new Error("Quantidade precisa ser maior que zero e não exceder o planejado.");
  result.separado=qty;result.status="SEPARADO";
 }else if(action==="ORGANIZAR"){
  if(clean(scan).toUpperCase()!==clean(row.sku).toUpperCase())throw new Error("Bipagem diferente do SKU solicitado.");
  if(clean(position).toUpperCase()!==clean(row.prateleira).toUpperCase())throw new Error("Confirme a prateleira de destino antes de organizar.");
  result.organizado=row.separado;result.status="ORGANIZADO";
 }else if(action==="REMOVER"){
  if(clean(scan).toUpperCase()!==clean(row.sku).toUpperCase())throw new Error("Confirme o SKU retirado da exposição.");
  if(clean(position).toUpperCase()!==clean(row.prateleira).toUpperCase())throw new Error("Confirme a prateleira antes da retirada.");
  const removed=number(amount);if(removed===null)throw new Error("Informe a quantidade física retirada.");
  result.organizado=removed;result.conferido=removed;result.status="CONFERIDO";
 }else if(action==="VERIFICAR"){
  if(clean(scan).toUpperCase()!==clean(row.sku).toUpperCase())throw new Error("Bipagem diferente do SKU do guia.");
  result.status="CONFERIDO";
 }else if(action==="RESOLVER"){
  result.exceptionReason="";result.status="PENDENTE";
 }else if(action==="CONFERIR"){
  if(row.organizado<1)throw new Error("Nenhuma unidade organizada para conferir.");
  result.conferido=row.organizado;result.status="CONFERIDO";
 }else if(action==="APROVAR"){
  if(row.status!=="CONFERIDO")throw new Error("A conferência ainda não foi concluída.");
  result.approvedBy=userId;result.status="APROVADO";
 }else if(action==="EXCECAO"){
  if(clean(reason).length<5)throw new Error("Explique a exceção com pelo menos cinco caracteres.");
  result.exceptionReason=clean(reason).slice(0,500);result.status="EXCECAO";
 }else if(action==="ATRIBUIR"){
  if(clean(assignee).length<2)throw new Error("Informe o responsável.");
  result.responsabilidade=clean(assignee).slice(0,80);
 }
 result.events.push({id:operationId,action,by:clean(userId),at:at||new Date().toISOString(),
  quantity:action==="SEPARAR"?result.separado:null,scan:clean(scan).toUpperCase(),reason:action==="EXCECAO"?result.exceptionReason:null});
 return result;
}
export function ambientacaoMetrics(rows){
 const total=rows.length;
 const byStatus={};let exceptions=0;
 for(const r of rows){byStatus[r.status]=(byStatus[r.status]||0)+1;if(r.status==="EXCECAO"||(r.excecao&&!["EXPOSICAO_NAO_CONFERIDA","SALDO_NAO_CONFERIDO"].includes(r.excecao)))exceptions++;}
 return {total,approved:byStatus.APROVADO||0,finished:(byStatus.CONFERIDO||0)+(byStatus.APROVADO||0),
  pending:(byStatus.PENDENTE||0),exceptions,percent:total?Math.round(100*(byStatus.APROVADO||0)/total):0};
}
export function exportAmbientacaoCsv(rows){
 const head=["guia","ciclo","cenario","sku","descricao","modulo","prateleira","posicao","capacidade","exposto","faltante","captacao","loja","retirada","status","responsabilidade","exceptionReason","pagina"];
 const csv=value=>'"'+String(value??"").replace(/"/g,'""')+'"';
 return "\ufeff"+[head.join(";"),...rows.map(r=>head.map(k=>csv(r[k])).join(";"))].join("\r\n");
}
