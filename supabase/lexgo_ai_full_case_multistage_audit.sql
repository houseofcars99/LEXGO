-- Human-supervised, resumable full-page analysis of case files.
-- Every indexed page receives an audit entry; no page is silently discarded.
create table if not exists public.ai_case_audit_jobs (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 case_id uuid not null,
 created_by uuid not null references auth.users(id),
 instruction text not null check(length(btrim(instruction)) between 10 and 2500),
 consent_at timestamptz not null default now(),
 state text not null default 'ready' check(state in ('ready','complete')),
 total_pages integer not null default 0,
 created_at timestamptz not null default now(),
 completed_at timestamptz,
 foreign key(case_id,organization_id) references public.cases(id,organization_id) on delete cascade
);
create index if not exists ai_case_audit_jobs_case on public.ai_case_audit_jobs(organization_id,case_id,created_at desc);
create table if not exists public.ai_case_audit_entries (
 job_id uuid not null references public.ai_case_audit_jobs(id) on delete cascade,
 document_id uuid not null,
 page_number integer not null,
 status text not null default 'pending' check(status in ('pending','running','complete')),
 attempt_id uuid,
 claimed_at timestamptz,
 analyzed_at timestamptz,
 primary key(job_id,document_id,page_number),
 foreign key(document_id,page_number) references public.ai_case_source_pages(document_id,page_number) on delete cascade
);
create index if not exists ai_case_audit_pending on public.ai_case_audit_entries(job_id,status,document_id,page_number);
create table if not exists public.ai_case_audit_batches (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null references public.ai_case_audit_jobs(id) on delete cascade,
 attempt_id uuid not null unique,
 page_refs jsonb not null default '[]'::jsonb,
 report text not null check(length(report)>0 and length(report)<=60000),
 model text not null,
 estimated_cost_usd numeric(18,8),
 created_at timestamptz not null default now()
);
create index if not exists ai_case_audit_batches_job on public.ai_case_audit_batches(job_id,created_at);
alter table public.ai_case_audit_jobs enable row level security;
alter table public.ai_case_audit_entries enable row level security;
alter table public.ai_case_audit_batches enable row level security;

create policy ai_case_audit_jobs_read on public.ai_case_audit_jobs for select to authenticated
 using (created_by=(select auth.uid()) and public.can_access_case(case_id));
create policy ai_case_audit_entries_read on public.ai_case_audit_entries for select to authenticated
 using (exists(select 1 from public.ai_case_audit_jobs j where j.id=job_id and j.created_by=(select auth.uid()) and public.can_access_case(j.case_id)));
create policy ai_case_audit_batches_read on public.ai_case_audit_batches for select to authenticated
 using (exists(select 1 from public.ai_case_audit_jobs j where j.id=job_id and j.created_by=(select auth.uid()) and public.can_access_case(j.case_id)));
revoke all on public.ai_case_audit_jobs, public.ai_case_audit_entries,public.ai_case_audit_batches from public,anon,authenticated;
grant select on public.ai_case_audit_jobs,public.ai_case_audit_entries,public.ai_case_audit_batches to authenticated;

create or replace function public.ai_begin_full_case_audit(
 p_case uuid,p_instruction text,p_consent boolean
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_org uuid;v_user uuid:=auth.uid();v_job uuid;v_total integer;
begin
 if v_user is null or not public.can_access_case(p_case) or p_consent is distinct from true
    or length(trim(coalesce(p_instruction,''))) not between 10 and 2500
 then raise exception 'INVALID_AUDIT_REQUEST'; end if;
 select c.organization_id into v_org from public.cases c where c.id=p_case;
 insert into public.ai_case_audit_jobs(organization_id,case_id,created_by,instruction)
 values(v_org,p_case,v_user,trim(p_instruction)) returning id into v_job;
 insert into public.ai_case_audit_entries(job_id,document_id,page_number)
 select v_job,p.document_id,p.page_number
 from public.ai_case_source_pages p
 join public.ai_case_source_documents d on d.id=p.document_id
 where p.organization_id=v_org and p.case_id=p_case and d.state='ready';
 get diagnostics v_total=row_count;
 if v_total=0 then raise exception 'CASE_INDEX_EMPTY'; end if;
 update public.ai_case_audit_jobs set total_pages=v_total where id=v_job;
 return v_job;
end $$;
revoke all on function public.ai_begin_full_case_audit(uuid,text,boolean) from public,anon;
grant execute on function public.ai_begin_full_case_audit(uuid,text,boolean) to authenticated;

-- Only the trusted Edge Function service role may reserve audit batches.
create or replace function public.ai_claim_full_case_audit_batch(
 p_job uuid,p_user uuid,p_attempt uuid,p_size integer default 4
) returns table(document_id uuid,page_number integer,filename text,content text,ocr_method text,ocr_confidence numeric)
language plpgsql security definer set search_path='' as $$
declare v_job public.ai_case_audit_jobs%rowtype;
begin
 if p_size not between 1 and 4 or p_attempt is null then raise exception 'INVALID_BATCH'; end if;
 select * into v_job from public.ai_case_audit_jobs j where j.id=p_job for update;
 if not found or v_job.created_by<>p_user or v_job.state<>'ready'
 then raise exception 'AUDIT_NOT_ACTIVE'; end if;
 if exists(select 1 from public.ai_case_audit_entries e where e.job_id=p_job and e.status='running'
  and e.claimed_at>now()-interval '10 minutes')
 then raise exception 'AUDIT_BUSY'; end if;
 -- An interrupted call can be retried after the hold expires.
 update public.ai_case_audit_entries set status='pending',attempt_id=null,claimed_at=null
 where job_id=p_job and status='running' and claimed_at<=now()-interval '10 minutes';
 return query
 with picked as (
  select e.job_id,e.document_id,e.page_number
  from public.ai_case_audit_entries e
  where e.job_id=p_job and e.status='pending'
  order by e.document_id,e.page_number limit p_size
  for update skip locked
 ), claimed as (
  update public.ai_case_audit_entries e
   set status='running',attempt_id=p_attempt,claimed_at=now()
  from picked p
  where e.job_id=p.job_id and e.document_id=p.document_id and e.page_number=p.page_number
  returning e.document_id,e.page_number
 )
 select c.document_id,c.page_number,d.filename,left(p.content,16000),
 p.ocr_method,p.ocr_confidence
 from claimed c
 join public.ai_case_source_pages p on p.document_id=c.document_id and p.page_number=c.page_number
 join public.ai_case_source_documents d on d.id=c.document_id
 order by c.document_id,c.page_number;
end $$;
revoke all on function public.ai_claim_full_case_audit_batch(uuid,uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.ai_claim_full_case_audit_batch(uuid,uuid,uuid,integer) to service_role;

create or replace function public.ai_finish_full_case_audit_batch(
 p_job uuid,p_attempt uuid,p_report text,p_model text,p_cost numeric
) returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer;v_refs jsonb;
begin
 if p_job is null or p_attempt is null or length(trim(coalesce(p_report,''))) not between 20 and 60000
 then raise exception 'INVALID_AUDIT_REPORT'; end if;
 select count(*),coalesce(jsonb_agg(jsonb_build_object('document_id',document_id,'page',page_number)),'[]'::jsonb)
 into v_count,v_refs from public.ai_case_audit_entries
 where job_id=p_job and attempt_id=p_attempt and status='running';
 if v_count=0 then raise exception 'AUDIT_ATTEMPT_MISSING'; end if;
 insert into public.ai_case_audit_batches(job_id,attempt_id,page_refs,report,model,estimated_cost_usd)
 values(p_job,p_attempt,v_refs,p_report,left(p_model,80),p_cost);
 update public.ai_case_audit_entries set status='complete',analyzed_at=now()
 where job_id=p_job and attempt_id=p_attempt and status='running';
 if not exists(select 1 from public.ai_case_audit_entries where job_id=p_job and status<>'complete')
 then update public.ai_case_audit_jobs
   set state='complete',completed_at=now() where id=p_job;
 end if;
 return v_count;
end $$;
revoke all on function public.ai_finish_full_case_audit_batch(uuid,uuid,text,text,numeric) from public,anon,authenticated;
grant execute on function public.ai_finish_full_case_audit_batch(uuid,uuid,text,text,numeric) to service_role;

create or replace function public.ai_reset_full_case_audit_batch(
 p_job uuid,p_attempt uuid
) returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
 update public.ai_case_audit_entries
  set status='pending',attempt_id=null,claimed_at=null
 where job_id=p_job and attempt_id=p_attempt and status='running';
 get diagnostics v_count=row_count;
 return v_count;
end $$;
revoke all on function public.ai_reset_full_case_audit_batch(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ai_reset_full_case_audit_batch(uuid,uuid) to service_role;
