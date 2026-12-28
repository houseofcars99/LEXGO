-- Indexed case files: preserve every extracted PDF page / DOCX text segment, no page/character cap.
create table if not exists public.ai_case_source_documents(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 case_id uuid not null,
 uploaded_by uuid not null references auth.users(id),
 filename text not null check(length(filename) between 1 and 255),
 source_type text not null check(source_type in ('pdf','docx')),
 page_count integer not null default 0 check(page_count>=0),
 indexed_count integer not null default 0 check(indexed_count>=0),
 state text not null default 'indexing' check(state in ('indexing','ready','failed')),
 created_at timestamptz not null default now(),
 foreign key(case_id,organization_id) references public.cases(id,organization_id) on delete cascade
);
create index if not exists ai_case_source_documents_case on public.ai_case_source_documents(organization_id,case_id,created_at desc);
create table if not exists public.ai_case_source_pages(
 document_id uuid not null references public.ai_case_source_documents(id) on delete cascade,
 page_number integer not null check(page_number>0),
 content text not null check(length(content)<=250000),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 case_id uuid not null,
 extracted_at timestamptz not null default now(),
 search_vector tsvector generated always as (to_tsvector('simple'::regconfig,content)) stored,
 primary key(document_id,page_number),
 foreign key(case_id,organization_id) references public.cases(id,organization_id) on delete cascade
);
create index if not exists ai_case_source_pages_vector on public.ai_case_source_pages using gin(search_vector);
create index if not exists ai_case_source_pages_case on public.ai_case_source_pages(organization_id,case_id,document_id,page_number);
alter table public.ai_case_source_documents enable row level security;
alter table public.ai_case_source_pages enable row level security;
create policy ai_sources_select on public.ai_case_source_documents for select to authenticated
 using (public.can_access_case(case_id));
create policy ai_sources_insert on public.ai_case_source_documents for insert to authenticated
 with check (uploaded_by=(select auth.uid()) and public.can_access_case(case_id));
create policy ai_sources_update on public.ai_case_source_documents for update to authenticated
 using (uploaded_by=(select auth.uid()) and public.can_access_case(case_id))
 with check (uploaded_by=(select auth.uid()) and public.can_access_case(case_id));
create policy ai_sources_delete on public.ai_case_source_documents for delete to authenticated
 using (uploaded_by=(select auth.uid()) and public.can_access_case(case_id));
create policy ai_pages_select on public.ai_case_source_pages for select to authenticated
 using (public.can_access_case(case_id));
create policy ai_pages_insert on public.ai_case_source_pages for insert to authenticated
 with check(public.can_access_case(case_id) and exists (
 select 1 from public.ai_case_source_documents d where d.id=document_id and d.case_id=ai_case_source_pages.case_id
 and d.organization_id=ai_case_source_pages.organization_id and d.uploaded_by=(select auth.uid())
 and d.state='indexing'));
-- Indexed pages are immutable: replacement requires deleting and re-indexing the document.
revoke all on public.ai_case_source_documents,public.ai_case_source_pages from anon;
grant select,insert,update,delete on public.ai_case_source_documents to authenticated;
grant select,insert on public.ai_case_source_pages to authenticated;
-- Retrieval is invokable by the authenticated user; RLS on case and pages applies.
create or replace function public.ai_retrieve_case_pages(
 p_case uuid,p_query text,p_max integer default 28
) returns table(document_id uuid,filename text,page_number integer,content text,score real)
 language sql stable security invoker set search_path='' as $$
 with terms as (
  select case when length(trim(coalesce(p_query,'')))>0
   then websearch_to_tsquery('simple'::regconfig,left(p_query,1200)) else null end as q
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
   case when within_doc<=2 then 0-score else 0-score end,
   page_number
  limit least(greatest(coalesce(p_max,28),1),60)
 )
 select chosen.document_id,chosen.filename,chosen.page_number,
  left(chosen.content,10000),chosen.score from chosen
 $$;
revoke all on function public.ai_retrieve_case_pages(uuid,text,integer) from public,anon;
grant execute on function public.ai_retrieve_case_pages(uuid,text,integer) to authenticated,service_role;

create table if not exists public.legal_source_index (
 id text primary key,
 source text not null check (source in ('ELI','SAOS')),
 title text not null,
 identifier text,
 public_url text not null,
 published_date date,
 metadata jsonb not null default '{}'::jsonb,
 last_checked_at timestamptz not null default now()
);
create index if not exists legal_source_index_search on public.legal_source_index using gin(to_tsvector('simple',title||' '||coalesce(identifier,'')));
alter table public.legal_source_index enable row level security;
create policy legal_source_index_read on public.legal_source_index for select to authenticated using(true);
revoke all on public.legal_source_index from anon,authenticated;
grant select on public.legal_source_index to authenticated;
grant select,insert,update,delete on public.legal_source_index to service_role;
comment on table public.legal_source_index is 'Public official legal metadata cached after ELI/SAOS lookups; no proprietary commentary.';
