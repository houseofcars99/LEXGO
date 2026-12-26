-- LEXGO: archival copy of tasks approved by the office administrator.
-- Apply after supabase/task_reviews_calendar_preferences.sql.
create table public.task_archive (
  task_id uuid primary key references public.tasks(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid not null,
  case_label text not null,
  task_title text not null,
  assignee_id uuid references auth.users(id),
  submission_note text not null default '',
  approval_note text not null default '',
  approved_by uuid not null references auth.users(id),
  approved_at timestamptz not null default now(),
  foreign key(case_id,organization_id) references public.cases(id,organization_id) on delete cascade
);
alter table public.task_archive enable row level security;
create policy task_archive_read on public.task_archive for select to authenticated
  using (public.can_access_case(case_id));
grant select on public.task_archive to authenticated;
revoke insert,update,delete on public.task_archive from anon,authenticated;
insert into public.task_archive(task_id,organization_id,case_id,case_label,task_title,assignee_id,submission_note,approval_note,approved_by,approved_at)
  select t.id,t.organization_id,t.case_id,coalesce(nullif(c.case_number,''),c.title),t.title,t.assignee_id,
    r.submission_note,r.feedback,coalesce(r.reviewed_by,r.submitted_by),coalesce(r.reviewed_at,now())
  from public.tasks t
  join public.task_reviews r on r.task_id=t.id
  join public.cases c on c.id=t.case_id
  where r.review_status='approved' and t.status='done'
  on conflict(task_id) do nothing;
create function public.finalize_task_review(p_task_id uuid,p_feedback text default '',p_archive_case_label text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype;
        r public.task_reviews%rowtype;
        c public.cases%rowtype;
        target_label text;
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  select * into t from public.tasks where id=p_task_id for update;
  if not found or not public.is_admin(t.organization_id) then raise exception 'Only office admin can approve'; end if;
  if length(trim(coalesce(p_feedback,'')))>3000 then raise exception 'Feedback too long'; end if;
  target_label:=trim(coalesce(p_archive_case_label,''));
  if length(target_label)>200 then raise exception 'File label too long'; end if;
  select * into c from public.cases where id=t.case_id and organization_id=t.organization_id;
  if not found then raise exception 'Related case not found'; end if;
  if target_label='' then target_label:=coalesce(nullif(c.case_number,''),c.title); end if;
  select * into r from public.task_reviews where task_id=p_task_id and review_status='pending' for update;
  if not found then raise exception 'Task is not pending review'; end if;
  update public.task_reviews set review_status='approved',feedback=trim(coalesce(p_feedback,'')),
    reviewed_by=auth.uid(),reviewed_at=now() where task_id=p_task_id;
  update public.tasks set status='done' where id=p_task_id;
  insert into public.task_archive(task_id,organization_id,case_id,case_label,task_title,assignee_id,
    submission_note,approval_note,approved_by)
  values(t.id,t.organization_id,t.case_id,target_label,t.title,t.assignee_id,
    r.submission_note,trim(coalesce(p_feedback,'')),auth.uid())
  on conflict(task_id) do nothing;
  insert into public.task_review_events(task_id,actor_id,action,note)
    values(p_task_id,auth.uid(),'approved',trim(coalesce(p_feedback,'')));
end $$;
revoke all on function public.finalize_task_review(uuid,text,text) from public;
grant execute on function public.finalize_task_review(uuid,text,text) to authenticated;
create or replace function public.review_submitted_task(p_task_id uuid,p_decision text,p_feedback text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype;
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  select * into t from public.tasks where id=p_task_id for update;
  if not found or not public.is_admin(t.organization_id) then raise exception 'Only office admin can review'; end if;
  if p_decision <> 'changes_requested' then raise exception 'Use finalize_task_review to approve and archive'; end if;
  if length(trim(coalesce(p_feedback,'')))<3 or length(trim(coalesce(p_feedback,'')))>3000
    then raise exception 'Feedback required (3-3000 characters)'; end if;
  update public.task_reviews set review_status='changes_requested',feedback=trim(p_feedback),
    reviewed_by=auth.uid(),reviewed_at=now() where task_id=p_task_id and review_status='pending';
  if not found then raise exception 'Task is not pending review'; end if;
  update public.tasks set status='doing' where id=p_task_id;
  insert into public.task_review_events(task_id,actor_id,action,note)
    values(p_task_id,auth.uid(),'changes_requested',trim(p_feedback));
end $$;
