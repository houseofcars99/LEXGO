-- A single draft can own exactly one full case audit. Old drafts and independent
-- audits keep their original workflow. No wallet balances or provider secrets change.
alter table public.ai_draft_runs add column if not exists full_case_audit boolean not null default false;
alter table public.ai_case_audit_jobs add column if not exists draft_run_id uuid references public.ai_draft_runs(id) on delete set null;
alter table public.ai_case_audit_jobs add column if not exists index_fingerprint text;
create unique index if not exists ai_case_audit_jobs_draft_run_unique on public.ai_case_audit_jobs(draft_run_id) where draft_run_id is not null;
grant insert(full_case_audit), select(full_case_audit) on public.ai_draft_runs to authenticated;
grant select(draft_run_id) on public.ai_case_audit_jobs to authenticated;
-- Clients cannot link jobs or set audit state themselves. The existing read RLS
-- restricts access to the creator and accessible case.
create or replace function public.ai_ensure_run_audit(p_run uuid)
returns uuid language plpgsql security definer set search_path to '' as $$
declare
 v_run public.ai_draft_runs%rowtype;
 v_job public.ai_case_audit_jobs%rowtype;
 v_user uuid:=auth.uid();
 v_org uuid;
 v_fingerprint text;
 v_total integer;
 v_job_id uuid;
begin
 if v_user is null then raise exception 'NOT_FOUND_OR_FORBIDDEN'; end if;
 select * into v_run from public.ai_draft_runs r where r.id=p_run for update;
 if not found or v_run.created_by<>v_user or public.can_access_case(v_run.case_id) is distinct from true
    or v_run.archived_at is not null or v_run.external_processing_consent is distinct from true
    or v_run.full_case_audit is distinct from true
 then raise exception 'NOT_FOUND_OR_FORBIDDEN'; end if;
 select c.organization_id into v_org from public.cases c where c.id=v_run.case_id;
 if v_org is distinct from v_run.organization_id then raise exception 'NOT_FOUND_OR_FORBIDDEN'; end if;
 if exists(select 1 from public.ai_case_source_documents d where d.organization_id=v_org and d.case_id=v_run.case_id
   and (d.state<>'ready' or d.indexed_count<>d.page_count or d.page_count<1 or d.page_count<>(select count(*) from public.ai_case_source_pages p where p.document_id=d.id and p.case_id=d.case_id and p.organization_id=d.organization_id)))
 then raise exception 'CASE_INDEX_INCOMPLETE'; end if;
 -- Snapshot of every ready document and its extracted page text. Changes after
 -- creation cannot be silently included in a draft based on a stale audit.
 select md5(string_agg(p.document_id::text||':'||p.page_number::text||':'||md5(coalesce(p.content,'')),',' order by p.document_id,p.page_number))
 into v_fingerprint from public.ai_case_source_pages p
 join public.ai_case_source_documents d on d.id=p.document_id
 where p.organization_id=v_org and p.case_id=v_run.case_id and d.state='ready';
 select * into v_job from public.ai_case_audit_jobs j where j.draft_run_id=p_run;
 if found then
   if v_job.organization_id<>v_org or v_job.case_id<>v_run.case_id or v_job.created_by<>v_user
   then raise exception 'NOT_FOUND_OR_FORBIDDEN'; end if;
   if v_job.index_fingerprint is distinct from v_fingerprint then raise exception 'CASE_INDEX_CHANGED'; end if;
   return v_job.id;
 end if;
 if coalesce(v_run.next_stage,0)>0 then
   if v_fingerprint is not null then raise exception 'CASE_INDEX_CHANGED'; end if;
   return null;
 end if;
 if v_fingerprint is null then
   if exists(select 1 from public.ai_case_source_documents d where d.organization_id=v_org and d.case_id=v_run.case_id)
   then raise exception 'CASE_INDEX_EMPTY'; end if;
   return null;
 end if;
 insert into public.ai_case_audit_jobs(organization_id,case_id,created_by,instruction,draft_run_id,index_fingerprint)
 values(v_org,v_run.case_id,v_user,left(trim(v_run.instructions),2500),p_run,v_fingerprint) returning id into v_job_id;
 insert into public.ai_case_audit_entries(job_id,document_id,page_number,segment_number)
 select v_job_id,p.document_id,p.page_number,g.seg
 from public.ai_case_source_pages p
 join public.ai_case_source_documents d on d.id=p.document_id
 cross join lateral generate_series(1,greatest(1,ceil(length(p.content)/12000.0)::integer)) g(seg)
 where p.organization_id=v_org and p.case_id=v_run.case_id and d.state='ready';
 get diagnostics v_total=row_count;
 if v_total=0 then raise exception 'CASE_INDEX_EMPTY'; end if;
 update public.ai_case_audit_jobs set total_pages=v_total where id=v_job_id;
 return v_job_id;
end $$;
revoke all on function public.ai_ensure_run_audit(uuid) from public, anon;
grant execute on function public.ai_ensure_run_audit(uuid) to authenticated;
