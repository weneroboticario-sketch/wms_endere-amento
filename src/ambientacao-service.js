// Estado compartilhado no Supabase. Tabela exclusiva; sem alterações em estoque.
const TABLE="wms_ambientacao_plans";
function check(client){if(!client)throw new Error("Conexão Supabase indisponível.");}
export async function listAmbientacaoPlans(client,warehouse){
 check(client);
 const {data,error}=await client.from(TABLE)
  .select("id,title,cycle_code,status,revision,updated_at,created_by")
  .eq("warehouse_code",warehouse).order("updated_at",{ascending:false}).limit(40);
 if(error)throw error;
 return data||[];
}
export async function getAmbientacaoPlan(client,warehouse,id){
 check(client);
 const {data,error}=await client.from(TABLE).select("*").eq("warehouse_code",warehouse).eq("id",id).single();
 if(error)throw error;
 return data;
}
export async function createAmbientacaoPlanRecord(client,warehouse,title,sources,rows){
 check(client);
 if(!rows.length)throw new Error("Plano sem itens.");
 const cycles=[...new Set(rows.map(r=>r.ciclo))].join(", ").slice(0,120);
 const {data,error}=await client.from(TABLE)
  .insert({warehouse_code:warehouse,title,cycle_code:cycles||"NAO_INFORMADO",sources,rows,
    revision:0,status:"EM_ANDAMENTO"})
  .select("id,revision,status,updated_at").single();
 if(error)throw error;
 return data;
}
export async function saveAmbientacaoPlanRecord(client,warehouse,id,revision,rows,status="EM_ANDAMENTO"){
 check(client);
 const {data,error}=await client.from(TABLE).update({rows,revision:revision+1,status})
  .eq("warehouse_code",warehouse).eq("id",id).eq("revision",revision)
  .select("id,revision,status,updated_at").maybeSingle();
 if(error)throw error;
 if(!data)throw new Error("Plano atualizado por outra pessoa; carregue a versão atual antes de continuar.");
 return data;
}

export async function getActiveAmbientacaoPlan(client,warehouse){
 check(client);
 const {data,error}=await client.from(TABLE).select("*")
  .eq("warehouse_code",warehouse)
  .in("status",["RASCUNHO","EM_ANDAMENTO"]).maybeSingle();
 if(error)throw error;
 return data||null;
}
