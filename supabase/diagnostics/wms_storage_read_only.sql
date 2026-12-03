-- Auditoria operacional WMS, somente leitura. Nao exclui nem atualiza dados.
-- Executar individualmente se a interface SQL nao suportar transacoes em lote.
-- As proporcoes em pg_stats sao estimativas, nao contagens exatas.

select pg_size_pretty(pg_database_size(current_database())) as banco_total;

select c.relname as tabela,
       pg_size_pretty(pg_relation_size(c.oid)) as dados,
       pg_size_pretty(pg_indexes_size(c.oid)) as indices,
       pg_size_pretty(pg_total_relation_size(c.oid)) as total
from pg_class c
join pg_namespace n on n.oid=c.relnamespace
where n.nspname in ('public','cron')
  and c.relkind='r'
order by pg_total_relation_size(c.oid) desc
limit 15;

select attname as coluna,
       most_common_vals::text as valores_frequentes,
       most_common_freqs::text as proporcoes_estimadas
from pg_stats
where schemaname='public'
  and tablename='wms_stock_positions'
  and attname in ('active','archived','source_type','warehouse_code')
order by attname;

select relname, n_live_tup as linhas_estimadas,
       n_dead_tup as linhas_mortas_estimadas,
       last_vacuum, last_autovacuum
from pg_stat_user_tables
where schemaname='public'
  and relname='wms_stock_positions';

select indexrelname as indice,
       pg_size_pretty(pg_relation_size(indexrelid)) as tamanho,
       idx_scan as consultas_desde_reset
from pg_stat_user_indexes
where schemaname='public'
  and relname='wms_stock_positions'
order by pg_relation_size(indexrelid) desc;

select relname, n_live_tup, n_dead_tup, last_vacuum, last_autovacuum
from pg_stat_all_tables
where schemaname='cron'
  and relname='job_run_details';

select jobid,jobname,schedule,active
from cron.job
order by jobid;

select jobid,status,count(*) as execucoes
from cron.job_run_details
group by jobid,status
order by jobid,status;

select count(*) as historicos_compactos,
       count(*) filter (where source_export_batch_id is not null) as com_lote_exportacao
from public.wms_replenishment_compact_history;

select count(*) as referencias_orfas_de_lote
from public.wms_replenishment_compact_history s
left join public.wms_replenishment_export_batches b
  on b.id=s.source_export_batch_id
where s.source_export_batch_id is not null
  and b.id is null;

-- Nao executar limpeza por estes resultados sem backup externo restaurado
-- e validacao de dependencias, de usuarios, de estoques e de reexportacao.
