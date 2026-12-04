// Ambientação Inteligente — parser and planner. Pure functions; no inventory writes.
// Imported guides are proposals, never authoritative inventory movements.
const LIMIT=1500;
const clean=value=>String(value??"").trim();
const int=(value,label)=>{if(clean(value)==="")throw new Error(label+" não pode ficar vazio.");const n=Number(value);if(!Number.isSafeInteger(n)||n<0)throw new Error(label+" precisa ser inteiro não negativo.");return n;};
const key=item=>[item.modulo.toUpperCase(),item.prateleira.toUpperCase(),item.posicao.toUpperCase()].join("|");
const itemKey=item=>key(item)+"|"+item.sku;
const normString=(v,label,max=100)=>{const s=clean(v);if(!s||s.length>max)throw new Error(label+" obrigatório (até "+max+" caracteres).");return s;};
function rowFrom(raw,i) {
  if(!raw||typeof raw!=="object")throw new Error("Linha "+(i+1)+" inválida.");
  const s=normString(raw.sku??raw.codigo,"SKU da linha "+(i+1),32);
  if(!/^\d{4,14}(?:[A-Z]{1,5})?$/i.test(s))throw new Error("SKU inválido na linha "+(i+1)+". Preserve zeros iniciais no arquivo.");
  const dimensionLabels=["frentes","empilhar","fundo"];
  const provided=dimensionLabels.filter(k=>clean(raw[k])!=="");
  if(provided.length&&provided.length!==3)throw new Error("Informe Frentes, Empilhar e Fundo juntos na linha "+(i+1)+".");
  const estimated=provided.length===3?provided.map(k=>int(raw[k],k)).reduce((a,b)=>a*b,1):null;
  if(estimated!=null&&!Number.isSafeInteger(estimated))throw new Error("Capacidade calculada excede o limite numérico.");
  const explicit=clean(raw.capacidade)!==""?int(raw.capacidade,"Capacidade da linha "+(i+1)):null;
  if(explicit!=null&&estimated!=null&&explicit!==estimated)throw new Error("Capacidade e dimensões divergentes na linha "+(i+1)+".");
  const capacity=explicit??estimated;
  if(capacity==null)throw new Error("Informe capacidade ou Frentes/Empilhar/Fundo na linha "+(i+1)+".");
  return {
    sku:s,descricao:clean(raw.descricao??raw.produto).slice(0,180),
    modulo:normString(raw.modulo,"Módulo da linha "+(i+1),70),
    prateleira:normString(raw.prateleira,"Prateleira da linha "+(i+1),70),
    posicao:normString(raw.posicao??raw.nivel,"Posição da linha "+(i+1),70),
    capacidade:capacity,capacidadeOrigem:estimated!=null||raw.capacidadeOrigem==="DIMENSOES"?"DIMENSOES":"INFORMADA",
    frentes:provided.length?int(raw.frentes,"Frentes"):null,empilhar:provided.length?int(raw.empilhar,"Empilhar"):null,fundo:provided.length?int(raw.fundo,"Fundo"):null,
    pagina:clean(raw.pagina)===""?null:int(raw.pagina,"Página do guia"),
    exposto:clean(raw.exposto??raw.quantidade_atual)===""?null:int(raw.exposto??raw.quantidade_atual,"Exposto da linha "+(i+1)),
    tipo:clean(raw.tipo||"PRODUTO").toUpperCase(),
    requerComposicao:!!raw.requerComposicao||/\b(COMB|COMBO|KIT)\b/i.test(clean(raw.descricao??raw.produto))
  };
}
export function normalizeGuide(source){
  if(!source||typeof source!=="object"||!Array.isArray(source.itens))throw new Error("Guia deve conter a lista itens.");
  if(source.itens.length<1||source.itens.length>LIMIT)throw new Error("Guia precisa de 1 a "+LIMIT+" itens.");
  const guide={nome:normString(source.nome||source.guia,"Nome do guia",120),versao:normString(source.versao,"Versão do guia",60),cenario:normString(source.cenario||"PADRAO","Cenário",70),itens:source.itens.map(rowFrom)};
  const seen=new Set();
  for(const item of guide.itens){
    if(item.tipo!=="PRODUTO")throw new Error("Tipo "+item.tipo+" requer composição validada. Não transformar combo em SKU simples.");
    const id=itemKey(item);if(seen.has(id))throw new Error("SKU repetido na mesma posição: "+item.sku+" / "+item.modulo+" / "+item.prateleira+".");
    seen.add(id);
  }
  return guide;
}
function splitDelimited(text,separator){
  const rows=[];let row=[],field="",quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else quoted=!quoted;}
    else if(c===separator&&!quoted){row.push(field);field="";}
    else if((c==="\n"||c==="\r")&&!quoted){if(c==="\r"&&text[i+1]==="\n")i++;row.push(field);field="";if(row.some(x=>x.trim()))rows.push(row);row=[];}
    else field+=c;
  }
  if(quoted)throw new Error("Aspas não fechadas na planilha.");
  row.push(field);if(row.some(x=>x.trim()))rows.push(row);
  return rows;
}
export function parseGuideFile(text,filename){
  const name=clean(filename).toLowerCase();
  if(name.endsWith(".json"))return normalizeGuide(JSON.parse(text));
  if(!name.endsWith(".csv"))throw new Error("Formato aceito neste estágio: CSV ou JSON. PDFs e ZIPs exigem interpretação e conferência próprias.");
  const headLine=text.replace(/^\uFEFF/,"").split(/\r?\n/,1)[0];
  const sep=(headLine.match(/;/g)||[]).length>=(headLine.match(/,/g)||[]).length?";":",";
  const table=splitDelimited(text.replace(/^\uFEFF/,""),sep);
  if(table.length<2)throw new Error("CSV sem itens.");
  const headers=table.shift().map(x=>clean(x).toLowerCase());
  const required=["sku","modulo","prateleira","posicao","exposto","nome","versao"];
  if(!headers.includes("capacidade")&&!["frentes","empilhar","fundo"].every(x=>headers.includes(x)))throw new Error("Informe capacidade ou Frentes/Empilhar/Fundo.");
  for(const col of required)if(!headers.includes(col))throw new Error("Falta coluna obrigatória: "+col);
  const raw=table.map(cols=>Object.fromEntries(headers.map((h,i)=>[h,cols[i]??""])));
  if(new Set(raw.map(x=>x.nome+"|"+x.versao+"|"+(x.cenario||"PADRAO"))).size!==1)throw new Error("Arquivo CSV mistura guias ou versões diferentes.");
  return normalizeGuide({nome:raw[0].nome,versao:raw[0].versao,cenario:raw[0].cenario||"PADRAO",itens:raw});
}
export function compareGuides(previous,current){
  const next=normalizeGuide(current),before=previous?normalizeGuide(previous):null;
  if(before&&(before.nome!==next.nome||before.cenario!==next.cenario))throw new Error("Guias de categorias ou cenários diferentes não devem ser comparados.");
  const oldMap=new Map((before?.itens||[]).map(x=>[itemKey(x),x]));
  const oldBySku=new Map();for(const row of before?.itens||[]){const a=oldBySku.get(row.sku)||[];a.push(row);oldBySku.set(row.sku,a);}
  const seen=new Set(),changes=[];
  for(const item of next.itens){
    const id=itemKey(item),same=oldMap.get(id);seen.add(id);
    const moved=!same&&(oldBySku.get(item.sku)||[]).length>0;
    const change=!before?"NOVO":same?(same.capacidade!==item.capacidade?"CAPACIDADE":"MANTER"):(moved?"MOVER":"INCLUIR");
    changes.push({...item,mudanca:change,anterior:same||null});
  }
  for(const item of before?.itens||[])if(!seen.has(itemKey(item))){
    // Moves will appear in the new placement and old placement; explicit remove is intentional.
    changes.push({...item,mudanca:"RETIRAR",anterior:item});
  }
  return changes;
}
export function createAmbientacaoPlan(current,previous,balances={}){
  const changes=compareGuides(previous,current);
  return changes.map(item=>{
    const stock=balances[item.sku]||{},captacao=stock.captacao??null,loja=stock.loja??null;
    const faltante=item.mudanca==="RETIRAR"?0:item.exposto==null?null:Math.max(0,item.capacidade-item.exposto);
    const retirada=item.mudanca==="RETIRAR"?0:captacao==null||faltante==null?null:Math.min(faltante,Math.max(0,captacao));
    const excecao=item.mudanca==="RETIRAR"?null:item.requerComposicao?"COMBO_SEM_COMPOSICAO":item.exposto!=null&&item.exposto>item.capacidade?"EXCESSO_CONFIRMADO":item.exposto==null?"EXPOSICAO_NAO_CONFERIDA":captacao==null?"SALDO_NAO_CONFERIDO":captacao<faltante?"SALDO_INSUFICIENTE":null;
    return {...item,faltante:item.mudanca==="RETIRAR"?0:faltante,retirada,captacao,loja,excecao};
  });
}
export function aggregateStockPositions(rows){
  const totals={};
  for(const row of rows){
    const code=clean(row.codigo_material);if(!code)continue;
    const type=clean(row.source_type).toUpperCase();
    const quantity=Number(type==="CAPTACAO"?row.total_disponivel:row.total_fisico);
    if(!Number.isFinite(quantity))continue;
    const item=totals[code]||(totals[code]={captacao:0,loja:0});
    if(type==="CAPTACAO")item.captacao+=Math.max(0,quantity);
    if(type==="LOJA")item.loja+=Math.max(0,quantity);
  }
  return totals;
}
