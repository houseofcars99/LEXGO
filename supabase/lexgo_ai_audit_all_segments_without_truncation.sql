-- Split unusually long individual PDF pages into audit segments; nothing is silently cut.
alter table public.ai_case_audit_entries add column if not exists segment_number integer not null default 1
 check(segment_number>=1);
alter table public.ai_case_audit_entries drop constraint if exists ai_case_audit_entries_pkey;
alter table public.ai_case_audit_entries
 add constraint ai_case_audit_entries_pkey primary key(job_id,document_id,page_number,segment_number);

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
 insert into public.ai_case_audit_entries(job_id,document_id,page_number,segment_number)
 select v_job,p.document_id,p.page_number,g.seg
 from public.ai_case_source_pages p
 join public.ai_case_source_documents d on d.id=p.document_id
 cross join lateral generate_series(1,greatest(1,ceil(length(p.content)/12000.0)::integer)) g(seg)
 where p.organization_id=v_org and p.case_id=p_case and d.state='ready';
 get diagnostics v_total=row_count;
 if v_total=0 then raise exception 'CASE_INDEX_EMPTY'; end if;
 update public.ai_case_audit_jobs set total_pages=v_total where id=v_job;
 return v_job;
end $$;

drop function if exists public.ai_claim_full_case_audit_batch(uuid,uuid,uuid,integer);
create function public.ai_claim_full_case_audit_batch(
 p_job uuid,p_user uuid,p_attempt uuid,p_size integer default 4
) returns table(document_id uuid,page_number integer,segment_number integer,filename text,content text,ocr_method text,ocr_confidence numeric)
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
 update public.ai_case_audit_entries set status='pending',attempt_id=null,claimed_at=null
 where job_id=p_job and status='running' and claimed_at<=now()-interval '10 minutes';
 return query
 with picked as (
  select e.job_id,e.document_id,e.page_number,e.segment_number
  from public.ai_case_audit_entries e
  where e.job_id=p_job and e.status='pending'
  order by e.document_id,e.page_number,e.segment_number limit p_size
  for update skip locked
 ), claimed as (
  update public.ai_case_audit_entries e
   set status='running',attempt_id=p_attempt,claimed_at=now()
  from picked p
  where e.job_id=p.job_id and e.document_id=p.document_id
    and e.page_number=p.page_number and e.segment_number=p.segment_number
  returning e.document_id,e.page_number,e.segment_number
 )
 select c.document_id,c.page_number,c.segment_number,d.filename,
  substr(p.content,((c.segment_number-1)*12000)+1,12000),
  p.ocr_method,p.ocr_confidence
 from claimed c
 join public.ai_case_source_pages p on p.document_id=c.document_id and p.page_number=c.page_number
 join public.ai_case_source_documents d on d.id=c.document_id
 order by c.document_id,c.page_number,c.segment_number;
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
 select count(*),coalesce(jsonb_agg(jsonb_build_object('document_id',document_id,'page',page_number,'segment',segment_number)),'[]'::jsonb)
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
comment on column public.ai_case_audit_entries.segment_number is
 'Long single-page text is analyzed in 12000-character non-overlapping segments; every segment receives a report.';
