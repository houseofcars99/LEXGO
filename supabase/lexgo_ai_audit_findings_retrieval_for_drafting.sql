create index if not exists ai_case_audit_batches_report_fts
 on public.ai_case_audit_batches using gin (to_tsvector('simple'::regconfig,report));

create or replace function public.ai_retrieve_audit_findings(
 p_case uuid,p_query text,p_max integer default 10
) returns table(report text,page_refs jsonb,created_at timestamptz)
language sql stable security invoker set search_path='' as $$
 with latest as (
  select j.id
  from public.ai_case_audit_jobs j
  where j.case_id=p_case and j.created_by=auth.uid() and j.state='complete'
    and public.can_access_case(p_case)
  order by j.completed_at desc nulls last limit 1
 ), words as (
  select distinct lower(m[1]) as term
  from regexp_matches(left(coalesce(p_query,''),1600),'([[:alnum:]]{4,})','g') m
  where lower(m[1]) not in ('sprawie','pozew','pozwu','pismo','odpowiedz','dokumenty','dokumentów','wniosek','analiza','podstawie','przygotuj','proszę')
  limit 24
 ), terms as (
  select case when count(*)>0 then
    to_tsquery('simple'::regconfig,string_agg(quote_literal(term),' | '))
    else null end as q from words
 )
 select left(b.report,3500),b.page_refs,b.created_at
 from public.ai_case_audit_batches b
 join latest j on j.id=b.job_id
 cross join terms
 order by
  case when terms.q is not null then ts_rank_cd(to_tsvector('simple'::regconfig,b.report),terms.q)
  else 0 end desc,b.created_at desc
 limit least(greatest(coalesce(p_max,10),1),20)
 $$;
revoke all on function public.ai_retrieve_audit_findings(uuid,text,integer) from public,anon;
grant execute on function public.ai_retrieve_audit_findings(uuid,text,integer) to authenticated,service_role;
