-- LEXGO TEAM v1 hardening: retain automatic case grants only while a task is assigned.
create table public.team_task_case_grants(
 organization_id uuid not null,
 case_id uuid not null,
 user_id uuid not null,
 granted_at timestamptz not null default now(),
 primary key (case_id,user_id),
 foreign key (case_id,user_id) references public.case_members(case_id,user_id) on delete cascade,
 foreign key (organization_id,user_id) references public.memberships(organization_id,user_id) on delete cascade
);
alter table public.team_task_case_grants enable row level security;
revoke all on public.team_task_case_grants from anon,authenticated;

create or replace function public.manage_task_case_access()
returns trigger language plpgsql security definer set search_path=''
as $$
declare v_old_case uuid;v_old_org uuid;v_old_user uuid;
declare v_new_case uuid;v_new_org uuid;v_new_user uuid;
begin
 if tg_op in ('UPDATE','DELETE') then
  v_old_case:=old.case_id;v_old_org:=old.organization_id;v_old_user:=old.assignee_id;
 end if;
 if tg_op in ('UPDATE','INSERT') then
  v_new_case:=new.case_id;v_new_org:=new.organization_id;v_new_user:=new.assignee_id;
 end if;
 if tg_op='INSERT'
   or (tg_op='UPDATE' and (v_old_case,v_old_org,v_old_user)
       is distinct from (v_new_case,v_new_org,v_new_user)) then
  if v_new_user is not null and
   not exists(select 1 from public.case_members
    where case_id=v_new_case and user_id=v_new_user) then
   insert into public.case_members(case_id,organization_id,user_id)
    values(v_new_case,v_new_org,v_new_user)
    on conflict(case_id,user_id) do nothing;
   -- Only track grants that the system created, not pre-existing manual access.
   insert into public.team_task_case_grants(organization_id,case_id,user_id)
   values(v_new_org,v_new_case,v_new_user)
   on conflict(case_id,user_id) do nothing;
  end if;
 end if;
 if tg_op='DELETE' or
    (tg_op='UPDATE' and (v_old_case,v_old_org,v_old_user)
       is distinct from (v_new_case,v_new_org,v_new_user)) then
  if v_old_user is not null and
    exists(select 1 from public.team_task_case_grants
      where case_id=v_old_case and user_id=v_old_user)
    and not exists(select 1 from public.tasks
      where case_id=v_old_case and assignee_id=v_old_user
        and (tg_op='DELETE' or id is distinct from old.id)) then
   delete from public.team_task_case_grants
    where case_id=v_old_case and user_id=v_old_user;
   delete from public.case_members where case_id=v_old_case and user_id=v_old_user;
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;

drop trigger if exists manage_task_case_access on public.tasks;
create trigger manage_task_case_access
after insert or update of assignee_id,case_id,organization_id or delete on public.tasks
for each row execute function public.manage_task_case_access();

-- From now on access is created atomically by the trigger, with a matching grant record.
create or replace function public.create_team_task(
 p_organization_id uuid,p_case_id uuid,p_title text,p_due_on date,p_assignee_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_id uuid;
begin
 if auth.uid() is null or not public.is_admin(p_organization_id) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 if p_assignee_id is null or char_length(btrim(p_title)) not between 2 and 240 then
  raise exception 'INVALID_TASK';
 end if;
 if not exists(select 1 from public.cases where id=p_case_id and organization_id=p_organization_id)
    or not exists(select 1 from public.memberships where organization_id=p_organization_id and user_id=p_assignee_id) then
  raise exception 'CASE_OR_TEAM_MEMBER_NOT_FOUND';
 end if;
 insert into public.tasks(organization_id,case_id,title,due_on,created_by,assignee_id)
 values(p_organization_id,p_case_id,btrim(p_title),p_due_on,auth.uid(),p_assignee_id)
 returning id into v_id;
 return v_id;
end $$;

create or replace function public.assign_team_task(p_task_id uuid,p_assignee_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_case uuid; v_org uuid;
begin
 select t.case_id,t.organization_id into v_case,v_org
 from public.tasks t where t.id=p_task_id for update;
 if v_org is null or not public.is_admin(v_org) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 if not exists(select 1 from public.memberships
  where organization_id=v_org and user_id=p_assignee_id) then
  raise exception 'TEAM_MEMBER_NOT_FOUND';
 end if;
 update public.tasks set assignee_id=p_assignee_id,updated_at=now() where id=p_task_id;
end $$;

-- Admin-only offboarding: revoke task assignments, remove case access, remove membership.
create or replace function public.remove_team_member(p_organization_id uuid,p_user_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_role text;
begin
 if auth.uid() is null or not public.is_admin(p_organization_id) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 if p_user_id=auth.uid() then raise exception 'CANNOT_REMOVE_YOURSELF'; end if;
 select role into v_role from public.memberships
 where organization_id=p_organization_id and user_id=p_user_id for update;
 if v_role is null then raise exception 'TEAM_MEMBER_NOT_FOUND'; end if;
 if v_role='admin' then raise exception 'CANNOT_REMOVE_ADMIN'; end if;
 update public.tasks set assignee_id=null,updated_at=now()
 where organization_id=p_organization_id and assignee_id=p_user_id;
 delete from public.memberships where organization_id=p_organization_id and user_id=p_user_id;
end $$;
revoke all on function public.remove_team_member(uuid,uuid) from public,anon,authenticated;
grant execute on function public.remove_team_member(uuid,uuid) to authenticated;
comment on table public.team_task_case_grants is 'System-managed case grants, auto-revoked when last assigned task is removed or reassigned. Manual case access is unaffected.';
