import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { captureDigest } from "../src/capture-atomic-staging.js";

const fixture = `
create schema auth; create schema private; create role authenticated; create role anon;
grant usage on schema auth,private,public to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function private.has_wms_role(text[]) returns boolean language sql as $$select true$$;
create function private.current_wms_allowed_warehouses() returns text[] language sql as $$select array['VDCG']$$;
create table wms_users(id text,auth_user_id uuid); insert into wms_users values('operator',auth.uid());
create table wms_stock_import_batches(id text primary key,created_at timestamptz default now(),warehouse_code text,source_type text,status text,request_id text,imported_by_id text,total_rows integer,ignored_rows integer,error_rows integer,updated_at timestamptz,finished_at timestamptz,notes text,error_message text,imported_rows integer,inserted_rows integer,updated_rows integer,unchanged_rows integer,deactivated_rows integer,negative_rows integer,alert_rows integer);
create table wms_stock_positions(id text primary key,created_at timestamptz,updated_at timestamptz,warehouse_code text,source_type text,batch_id text,codigo_material text,nome_material text,total_fisico numeric,total_alocado numeric,total_disponivel numeric,estacao text,rack text,linha text,coluna text,codigo_endereco text,active boolean,is_sellable boolean,record_hash text,last_seen_batch_id text);
create unique index on wms_stock_positions(warehouse_code,source_type,codigo_material,coalesce(codigo_endereco,'')) where active is true;
create table wms_stock_alerts(id text primary key,created_at timestamptz,updated_at timestamptz,resolved_at timestamptz,warehouse_code text,source_type text,alert_type text,codigo_material text,nome_material text,saldo_loja numeric,saldo_captacao numeric,localizacao_captacao text,batch_id text,active boolean);
create table wms_bindings(id text primary key,sku text,rua text,rack text,linha text,letra text,location_code text,area_code integer,area_name text,product_name text,warehouse_id text,warehouse_code text,created_at timestamptz,updated_at timestamptz);
create unique index on wms_bindings(warehouse_code,sku,location_code);
grant select on wms_users to authenticated;
grant select,insert,update,delete on wms_stock_positions,wms_stock_import_batches,wms_stock_alerts,wms_bindings to authenticated;
`;
const plan = (sku,location) => ({id:"binding-new-"+sku,sku,rua:"1",rack:"1",linha:"1",letra:"A",location_code:location,warehouse_code:"VDCG",area_code:1,area_name:"Alto Giro",product_name:"Produto",warehouse_id:"VDCG"});
const row = (sku,qty,loc="") => ({codigo_material:sku,nome_material:"Produto",total_fisico:qty,total_alocado:0,total_disponivel:qty,estacao:"",rack:"",linha:"",coluna:"",codigo_endereco:loc,sem_localizacao:!loc,is_sellable:true,record_hash:"hash"});
test("atomic PostgreSQL candidate: exact manifest, rollback after writes, locations, zeros, alerts, scope, retry",async()=>{
 const db = new PGlite();
 try {
  await db.exec(fixture);
  await db.exec(await readFile(new URL("../supabase/migrations/20261015155644_main_import_binding_natural_key.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../supabase/proposals/wms_capture_atomic_staging_20261224.sql",import.meta.url),"utf8"));
  const rpcSettings=(await db.query("select proname,proconfig from pg_proc where proname in ('wms_capture_preview_v4','wms_capture_finalize_v4') order by proname")).rows;
  assert.ok(rpcSettings[0].proconfig.includes('statement_timeout=55s'));
  assert.ok(rpcSettings[1].proconfig.includes('statement_timeout=45s'));
  await db.exec(`insert into wms_stock_positions(id,warehouse_code,source_type,codigo_material,codigo_endereco,total_fisico,total_alocado,total_disponivel,active,batch_id) values
 ('old','VDCG','CAPTACAO','10001','R02-RK01-L01-A',10,0,10,true,'previous'),
 ('absent','VDCG','CAPTACAO','10002','R03-RK01-L01-A',5,0,5,true,'previous'),
 ('outside','VDAR','CAPTACAO','10002','R03-RK01-L01-A',99,0,99,true,'previous');
 insert into wms_bindings(id,sku,location_code,warehouse_code) values
 ('old-binding','10001','R02-RK01-L01-A','VDCG'),('absent-binding','10002','R03-RK01-L01-A','VDCG'),('outside-binding','10001','R02-RK01-L01-A','VDAR');`);
  const rows=[row("10001",12,"R01-RK01-L01-A"),row("10003",-2)];
  const digest=await captureDigest(rows);
  await db.query("insert into wms_stock_import_batches(id,warehouse_code,source_type,status,request_id,imported_by_id,total_rows,ignored_rows,error_rows,imported_rows) values('b','VDCG','CAPTACAO','PROCESSING',$1,'operator',2,0,0,0)",["capture-v4:"+digest]);
  await db.exec("set role authenticated");
  const stage=(start,items)=>db.query("select public.wms_capture_stage_chunk_v4('b',$1,$2,2,$3) n",[digest,start,JSON.stringify(items)]);
  await stage(0,rows.slice(0,1));
  await assert.rejects(db.query("select public.wms_capture_preview_v4('b',$1)",[digest]),/incompleto/);
  await stage(0,rows.slice(0,1));
  await stage(1,rows.slice(1));
  await assert.rejects(stage(1,[row("10003",-3)]),/divergente/);
  const preview=(await db.query("select public.wms_capture_preview_v4('b',$1) data",[digest])).rows[0].data;
  assert.equal(preview.absent,1);
  const finalize=(confirmed,bindingPlan)=>db.query("select public.wms_capture_finalize_v4('b',$1,$2,$3,$4::jsonb) data",[digest,preview.revision,confirmed,JSON.stringify(bindingPlan)]);
  await assert.rejects(finalize(false,{upserts:[],deleteIds:[]}),/não confirmada/);
  await assert.rejects(finalize(true,{upserts:[],deleteIds:[]}),/Endereços divergentes/);
  const positions=()=>db.query("select id,total_disponivel,active,batch_id from wms_stock_positions order by id");
  assert.equal((await positions()).rows.length,3);
  assert.equal((await db.query("select count(*)::int n from wms_capture_audit_v4")).rows[0].n,0);
  assert.equal(Number((await positions()).rows.find(r=>r.id==="absent").total_disponivel),5);
  const good={upserts:[plan("10001","R01-RK01-L01-A")],deleteIds:["old-binding"]};
  const done=(await finalize(true,good)).rows[0].data;
  assert.equal(done.status,"COMPLETED");assert.equal(done.imported_rows,2);assert.equal(done.zeroed,1);
  assert.equal((await db.query("select count(*)::int n from wms_capture_audit_v4")).rows[0].n,4);
  assert.equal((await db.query("select count(*)::int n from wms_capture_stage_chunks")).rows[0].n,0);
  assert.equal((await positions()).rows.find(r=>r.id==="old").active,false);
  assert.equal(Number((await positions()).rows.find(r=>r.id==="absent").total_disponivel),0);
  assert.equal(Number((await positions()).rows.find(r=>r.id==="outside").total_disponivel),99);
  assert.equal((await db.query("select count(*)::int n from wms_bindings where id='absent-binding'")).rows[0].n,1);
  assert.equal((await db.query("select count(*)::int n from wms_stock_alerts where active")).rows[0].n,1);
  const retried=(await finalize(true,good)).rows[0].data;
  assert.equal(retried.status,"COMPLETED");
  await db.exec("reset role; update private.wms_capture_release_control_v4 set enforce_atomic=true; set role authenticated");
  await assert.rejects(db.exec("insert into wms_stock_import_batches(id,warehouse_code,source_type,status,request_id) values('legacy','VDCG','CAPTACAO','PROCESSING','legacy')"),/Atualize o WMS/);
  await db.exec("insert into wms_stock_import_batches(id,warehouse_code,source_type,status,request_id) values('legacy-loja','VDCG','LOJA','PROCESSING','legacy'),('legacy-outro','VDAR','CAPTACAO','PROCESSING','legacy')");
  await db.exec("set role anon");await assert.rejects(finalize(true,good),/permission denied/);
 }finally{await db.close();}
});

test("PostgreSQL isolated load: 32.981 positions then 1.137 compact snapshot, preserving absent locations",async()=>{
 const db=new PGlite();
 try {
  await db.exec(fixture);
  await db.exec(await readFile(new URL("../supabase/migrations/20261015155644_main_import_binding_natural_key.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../supabase/proposals/wms_capture_atomic_staging_20261224.sql",import.meta.url),"utf8"));
  const upload=async(id,rows)=>{
   const digest=await captureDigest(rows);
   await db.query("insert into wms_stock_import_batches(id,warehouse_code,source_type,status,request_id,imported_by_id,total_rows,ignored_rows,error_rows,imported_rows) values($1,'VDCG','CAPTACAO','PROCESSING',$2,'operator',$3,0,0,0)",[id,"capture-v4:"+digest,rows.length]);
   for(let i=0;i<rows.length;i+=500) {
    const part=rows.slice(i,i+500);
    const ack=await db.query("select public.wms_capture_stage_chunk_v4($1,$2,$3,$4,$5) n",[id,digest,i,rows.length,JSON.stringify(part)]);
    assert.equal(ack.rows[0].n,part.length);
   }
   const preview=(await db.query("select public.wms_capture_preview_v4($1,$2) data",[id,digest])).rows[0].data;
   assert.equal(preview.total,rows.length);
   const result=(await db.query("select public.wms_capture_finalize_v4($1,$2,$3,true,$4::jsonb) data",[id,digest,preview.revision,JSON.stringify({upserts:[],deleteIds:[]})])).rows[0].data;
   assert.equal(result.status,"COMPLETED");assert.equal(result.imported_rows,rows.length);
   return result;
  };
  await db.exec("set role authenticated");
  const all=Array.from({length:32981},(_,i)=>row(String(i+10000),1));
  const t=Date.now();
  const big=await upload("big",all);
  assert.equal(big.inserted_rows,32981);
  const small=await upload("small",all.slice(0,1137));
  assert.equal(small.zeroed,31844);
  const counts=(await db.query("select count(*)::int active,count(*) filter(where total_disponivel>0)::int positive from wms_stock_positions where active and warehouse_code='VDCG' and source_type='CAPTACAO'")).rows[0];
  assert.deepEqual(counts,{active:32981,positive:1137});
  console.log("Isolated synthetic load + compact snapshot: "+(Date.now()-t)+" ms");
 } finally {await db.close();}
});
