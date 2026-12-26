-- LEXGO: role-checked task handoff and per-user calendar colors.
-- Applied to project owuniutwaqevwbzjcqls as migration task_reviews_calendar_preferences.
-- Keep this script for recreating the extension in a new database after schema.sql.
create table public.task_reviews (
  task_id uuid primary key references public.tasks(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  review_status text not null check (review_status in ('pending','changes_requested','approved')),
  submission_note text not null default '',
  feedback text not null default '',
  submitted_by uuid not null references auth.users(id),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  revision integer not null default 1
);
create table public.task_review_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('submitted','approved','changes_requested')),
  note text not null default '',
  occurred_at timestamptz not null default now()
);
create table public.calendar_preferences (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  colors jsonb not null default '{"overdue":"#DC3545","soon":"#FF6A00","upcoming":"#EAB308","later":"#3B82F6","done":"#16A34A"}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (organization_id,user_id),
  constraint valid_colors check (
    jsonb_typeof(colors)='object'
    and colors ?& array['overdue','soon','upcoming','later','done']
    and colors->>'overdue' ~ '^#[[:xdigit:]]{6}$'
    and colors->>'soon' ~ '^#[[:xdigit:]]{6}$'
    and colors->>'upcoming' ~ '^#[[:xdigit:]]{6}$'
    and colors->>'later' ~ '^#[[:xdigit:]]{6}$'
    and colors->>'done' ~ '^#[[:xdigit:]]{6}$'
  )
);
alter table public.task_reviews enable row level security;
alter table public.task_review_events enable row level security;
alter table public.calendar_preferences enable row level security;
create policy reviews_read on public.task_reviews for select to authenticated using (
  public.is_admin(organization_id) or exists (
    select 1 from public.tasks t where t.id=task_id and t.assignee_id=(select auth.uid())
      and public.can_access_case(t.case_id)
  )
);
create policy events_read on public.task_review_events for select to authenticated using (
  exists (select 1 from public.tasks t where t.id=task_id and (
    public.is_admin(t.organization_id) or
    (t.assignee_id=(select auth.uid()) and public.can_access_case(t.case_id))
  ))
);
create policy prefs_read on public.calendar_preferences for select to authenticated
  using (user_id=(select auth.uid()) and public.is_member(organization_id));
create policy prefs_insert on public.calendar_preferences for insert to authenticated
  with check (user_id=(select auth.uid()) and public.is_member(organization_id));
create policy prefs_update on public.calendar_preferences for update to authenticated
  using (user_id=(select auth.uid()) and public.is_member(organization_id))
  with check (user_id=(select auth.uid()) and public.is_member(organization_id));
grant select on public.task_reviews, public.task_review_events to authenticated;
grant select,insert,update on public.calendar_preferences to authenticated;
revoke insert,update,delete on public.task_reviews,public.task_review_events from authenticated,anon;
revoke update on public.tasks from authenticated;
create function public.submit_task_for_review(p_task_id uuid,p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype;
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  select * into t from public.tasks where id=p_task_id for update;
  if not found or t.assignee_id is distinct from auth.uid() or not public.can_access_case(t.case_id)
    then raise exception 'Not assigned to this task'; end if;
  if t.status='done' then raise exception 'Task already approved'; end if;
  if length(trim(coalesce(p_note,'')))>3000 then raise exception 'Submission note too long'; end if;
  if exists (select 1 from public.task_reviews where task_id=p_task_id and review_status='pending')
    then raise exception 'Already pending review'; end if;
  insert into public.task_reviews(task_id,organization_id,review_status,submission_note,submitted_by)
    values(p_task_id,t.organization_id,'pending',trim(coalesce(p_note,'')),auth.uid())
  on conflict(task_id) do update set
    review_status='pending', submission_note=excluded.submission_note,
    submitted_by=auth.uid(), submitted_at=now(), reviewed_by=null,
    reviewed_at=null, feedback='', revision=public.task_reviews.revision+1;
  update public.tasks set status='doing' where id=p_task_id;
  insert into public.task_review_events(task_id,actor_id,action,note)
    values(p_task_id,auth.uid(),'submitted',trim(coalesce(p_note,'')));
end $$;
create function public.review_submitted_task(p_task_id uuid,p_decision text,p_feedback text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare t public.tasks%rowtype;
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  select * into t from public.tasks where id=p_task_id for update;
  if not found or not public.is_admin(t.organization_id)
    then raise exception 'Only office admin can review'; end if;
  if p_decision not in ('approved','changes_requested') then raise exception 'Invalid decision'; end if;
  if length(trim(coalesce(p_feedback,'')))>3000 then raise exception 'Feedback too long'; end if;
  if p_decision='changes_requested' and length(trim(coalesce(p_feedback,'')))<3
    then raise exception 'Feedback is required for corrections'; end if;
  update public.task_reviews set review_status=p_decision,feedback=trim(coalesce(p_feedback,'')),
    reviewed_by=auth.uid(),reviewed_at=now()
    where task_id=p_task_id and review_status='pending';
  if not found then raise exception 'Task is not pending review'; end if;
  update public.tasks set status=case when p_decision='approved' then 'done' else 'doing' end
    where id=p_task_id;
  insert into public.task_review_events(task_id,actor_id,action,note)
    values(p_task_id,auth.uid(),p_decision,trim(coalesce(p_feedback,'')));
end $$;
revoke all on function public.submit_task_for_review(uuid,text),
  public.review_submitted_task(uuid,text,text) from public;
grant execute on function public.submit_task_for_review(uuid,text),
  public.review_submitted_task(uuid,text,text) to authenticated;
