// Candidatos do próprio guia de ambientação. Nunca autoriza substituição entre SKUs.
const normalize=text=>String(text||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase();
const STOP=new Set(["DE","DO","DA","E","COM","PARA","V2","V3","ML","G","UN","DES","COL","LOC","HID","CPO","KIT","COMBO","COMB"]);
const tokens=s=>new Set(normalize(s).split(/[^A-Z0-9]+/).filter(w=>w.length>=3&&!STOP.has(w)&&!/^\d+$/.test(w)));
export function suggestAmbientacaoAlternatives(target,rows,{limit=5}={}){
 if(!target?.sku||!Array.isArray(rows))return [];
 const basic=tokens(target.descricao),suggestions=[];
 for(const row of rows){
  if(row.id===target.id||row.status==="APROVADO")continue;
  const sameSku=row.sku===target.sku;
  if(!sameSku&&row.guia!==target.guia)continue;
  if(!sameSku&&(row.requerComposicao||target.requerComposicao))continue;
  const candidateTokens=tokens(row.descricao);
  const overlap=[...basic].filter(t=>candidateTokens.has(t)).length;
  const similarity=basic.size&&candidateTokens.size?
   overlap/Math.max(basic.size,candidateTokens.size):0;
  if(!sameSku&&(overlap<2||similarity<0.5))continue;
  const cap=Number(row.captacao);
  const available=Number.isFinite(cap)&&row.captacao!=null?Math.max(0,cap):null;
  suggestions.push({
   sku:row.sku,descricao:row.descricao,guia:row.guia,prateleira:row.prateleira,
   posicao:row.posicao,disponivel:available,
   tipo:sameSku?"MESMO_SKU_OUTRA_POSICAO":"CANDIDATO_SIMILAR_NAO_VALIDADO",
   confianca:sameSku?"IDENTICO":"SOMENTE_SEMELHANCA_DE_DESCRICAO"
  });
 }
 return suggestions.sort((a,b)=>(a.tipo===b.tipo?0:a.tipo==="MESMO_SKU_OUTRA_POSICAO"?-1:1)
  ||((b.disponivel??-1)-(a.disponivel??-1))
  ||a.sku.localeCompare(b.sku)).slice(0,limit);
}
