create or replace function public.ai_retrieve_case_pages(
 p_case uuid,p_query text,p_max integer default 28
) returns table(document_id uuid,filename text,page_number integer,content text,score real)
language sql stable security invoker set search_path='' as $$
 with words as (
  select distinct lower(m[1]) as term
  from regexp_matches(left(coalesce(p_query,''),1600),'([[:alnum:]]{4,})','g') m
  where lower(m[1]) not in ('sprawie','pozew','pozwu','pismo','odpowiedz','dokumenty','dokumentów','wniosek','analiza','podstawie','przygotuj','proszę')
  limit 24
 ), terms as (
  select case when count(*)>0 then
    to_tsquery('simple'::regconfig,string_agg(quote_literal(term),' | '))
    else null end as q from words
 ), ranked as (
  select p.document_id,d.filename,p.page_number,p.content,
   case when terms.q is not null then ts_rank_cd(p.search_vector,terms.q) else 0 end as score,
   row_number() over(partition by p.document_id order by
    case when terms.q is not null then ts_rank_cd(p.search_vector,terms.q) else 0 end desc,p.page_number) as within_doc
  from public.ai_case_source_pages p
  join public.ai_case_source_documents d on d.id=p.document_id
  cross join terms
  where p.case_id=p_case and d.case_id=p_case and d.state='ready'
  and public.can_access_case(p_case)
 ), chosen as (
  select * from ranked
  order by case when within_doc<=2 then 0 else 1 end,
   score desc,page_number
  limit least(greatest(coalesce(p_max,28),1),60)
 )
 select chosen.document_id,chosen.filename,chosen.page_number,
  left(chosen.content,10000),chosen.score from chosen
 $$;
revoke all on function public.ai_retrieve_case_pages(uuid,text,integer) from public,anon;
grant execute on function public.ai_retrieve_case_pages(uuid,text,integer) to authenticated,service_role;
