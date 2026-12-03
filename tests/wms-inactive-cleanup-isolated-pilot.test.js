// Simulacao local no PGlite; ESTE ARQUIVO NAO CONECTA AO SUPABASE.
// Delete ocorre exclusivamente no banco descartavel de cada teste e e revertido por ROLLBACK.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';

test('piloto de limpeza local remove apenas duplicata inativa vazia e faz rollback', async () => {
 const db=new PGlite();
 try {
  await db.exec(`
   create table public.wms_stock_positions(
     id text primary key,warehouse_code text,source_type text,codigo_material text,
     codigo_endereco text, batch_id text, active boolean,archived boolean,
     total_fisico numeric,total_alocado numeric,total_disponivel numeric,
     record_hash text,updated_at timestamptz
   );
   create table public.wms_stock_import_batches(
     id text primary key,warehouse_code text,source_type text
   );
   insert into public.wms_stock_import_batches values ('b1','VDCG','CAPTACAO');
   insert into public.wms_stock_positions values
     ('live','VDCG','CAPTACAO','01234','','b1',true,false,5,5,0,'hash','2026-12-01'),
     ('old-zero','VDCG','CAPTACAO','01234','','b1',false,false,0,0,0,'','2026-01-01'),
     ('old-nonzero','VDCG','CAPTACAO','01234','','b1',false,false,2,0,2,'','2026-01-01'),
     ('old-hashed','VDCG','CAPTACAO','01234','','b1',false,false,0,0,0,'hash','2026-01-01'),
     ('old-other-vd','VDCO','CAPTACAO','01234','','b1',false,false,0,0,0,'','2026-01-01'),
     ('old-loja','VDCG','LOJA','01234','','b1',false,false,0,0,0,'','2026-01-01'),
     ('old-orphan','VDCG','CAPTACAO','05555','','b1',false,false,0,0,0,'','2026-01-01'),
     ('old-unknown-batch','VDCG','CAPTACAO','01234','','unknown',false,false,0,0,0,'','2026-01-01'),
     ('old-archived','VDCG','CAPTACAO','01234','','b1',false,true,0,0,0,'','2026-01-01'),
     ('old-recent','VDCG','CAPTACAO','01234','','b1',false,false,0,0,0,'','2099-01-01');
  `);
  const before=(await db.query(`select count(*)::integer rows,
    sum(total_fisico)::integer total_physical,
    count(*) filter(where active)::integer active_rows
    from public.wms_stock_positions`)).rows[0];
  await db.exec('begin;');
  const deleted=await db.query(`
   delete from public.wms_stock_positions s
   where s.warehouse_code='VDCG'
     and s.source_type='CAPTACAO'
     and s.active is false and s.archived is false
     and coalesce(s.total_fisico,0)=0 and coalesce(s.total_alocado,0)=0
     and coalesce(s.total_disponivel,0)=0
     and coalesce(s.codigo_endereco,'')=''
     and coalesce(s.record_hash,'')=''
     and s.updated_at < now()-interval '90 days'
     and exists (select 1 from public.wms_stock_positions a
       where a.warehouse_code=s.warehouse_code and a.source_type=s.source_type
         and a.codigo_material=s.codigo_material
         and coalesce(a.codigo_endereco,'')=coalesce(s.codigo_endereco,'')
         and a.active is true and a.id<>s.id)
     and exists (select 1 from public.wms_stock_import_batches b
       where b.id=s.batch_id and b.warehouse_code=s.warehouse_code
         and b.source_type=s.source_type)
   returning s.id
  `);
  assert.deepEqual(deleted.rows.map(r=>r.id),['old-zero']);
  const after=(await db.query(`select count(*)::integer rows,
    sum(total_fisico)::integer total_physical,
    count(*) filter(where active)::integer active_rows
    from public.wms_stock_positions`)).rows[0];
  assert.equal(after.rows,before.rows-1);
  assert.equal(after.active_rows,before.active_rows);
  assert.equal(after.total_physical,before.total_physical);
  const live=(await db.query("select codigo_material,total_fisico,active from public.wms_stock_positions where id='live'")).rows[0];
  assert.equal(live.codigo_material,'01234');
  assert.equal(Number(live.total_fisico),5);
  assert.equal(live.active,true);
  await db.exec('rollback;');
  const restored=(await db.query('select count(*)::integer rows from public.wms_stock_positions')).rows[0];
  assert.equal(restored.rows,before.rows);
 } finally { await db.close(); }
});
