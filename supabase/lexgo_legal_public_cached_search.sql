create or replace function public.legal_search_index(p_query text,p_max integer default 20)
 returns table(id text,source text,title text,identifier text,public_url text,published_date date,last_checked_at timestamptz)
 language sql stable security invoker set search_path='' as $$
 select l.id,l.source,l.title,l.identifier,l.public_url,l.published_date,l.last_checked_at
 from public.legal_source_index l
 where length(trim(coalesce(p_query,'')))>=3
 and to_tsvector('simple'::regconfig,l.title||' '||coalesce(l.identifier,'')) @@
  websearch_to_tsquery('simple'::regconfig,left(p_query,160))
 order by ts_rank_cd(to_tsvector('simple'::regconfig,l.title||' '||coalesce(l.identifier,'')),
  websearch_to_tsquery('simple'::regconfig,left(p_query,160))) desc,l.last_checked_at desc
 limit least(greatest(coalesce(p_max,20),1),50)
 $$;
revoke all on function public.legal_search_index(text,integer) from public,anon;
grant execute on function public.legal_search_index(text,integer) to authenticated;
