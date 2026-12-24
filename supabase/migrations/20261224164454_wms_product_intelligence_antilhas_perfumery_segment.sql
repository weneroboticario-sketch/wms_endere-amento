-- Business rules confirmed by VDCG: only EMBALAGENS are Antilhas.
alter table public.wms_product_intelligence
 add column is_antilhas boolean generated always as (category = 'EMBALAGENS') stored,
 add column perfumery_segment text,
 add constraint wms_product_intelligence_perfumery_segment_check
 check (perfumery_segment is null or (category = 'PERFUMARIA' and perfumery_segment in ('FEMININO','MASCULINO','UNISSEX')));
comment on column public.wms_product_intelligence.is_antilhas is 'Derived solely from category EMBALAGENS; no other category is Antilhas.';
comment on column public.wms_product_intelligence.perfumery_segment is 'Verified gender segment only for PERFUMARIA. NULL means unclassified for perfume or not applicable for other categories; no description-based inference.';
