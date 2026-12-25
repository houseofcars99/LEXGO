-- LEXGO TEAM v1 | 2026-12-25
-- Strict separation between staff roles and administrative permissions.

create table public.team_profiles (
 organization_id uuid not null,
 user_id uuid not null,
 display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
 position text not null check (char_length(btrim(position)) between 2 and 100),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 primary key (organization_id,user_id),
 foreign key (organization_id,user_id)
   references public.memberships(organization_id,user_id) on delete cascade
);
alter table public.team_profiles enable row level security;
create policy team_profiles_read on public.team_profiles for select to authenticated
 using (public.is_member(organization_id));
create policy team_profiles_insert on public.team_profiles for insert to authenticated
 with check (public.is_admin(organization_id));
create policy team_profiles_update on public.team_profiles for update to authenticated
 using (public.is_admin(organization_id))
 with check (public.is_admin(organization_id));
revoke all on public.team_profiles from anon,authenticated;
grant select,insert,update on public.team_profiles to authenticated;

insert into public.team_profiles(organization_id,user_id,display_name,position)
select organization_id,user_id,
 case when role='admin' then 'Administrator kancelarii' else 'Członek zespołu' end,
 case when role='admin' then 'Właściciel kancelarii' else 'Prawnik' end
from public.memberships on conflict do nothing;

-- Secure shareable invitations. Only hashes are persisted; raw secrets are returned
-- once to the authenticated admin. No automatic email is sent.
create table public.team_invitations (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 email text not null check (char_length(btrim(email)) between 5 and 254),
 display_name text not null check (char_length(btrim(display_name)) between 2 and 120),
 position text not null check (char_length(btrim(position)) between 2 and 100),
 token_digest text not null unique check (length(token_digest)=64),
 invited_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '7 days'),
 accepted_by uuid references auth.users(id),
 accepted_at timestamptz,
 revoked_at timestamptz
);
create index team_invitations_by_org on public.team_invitations(organization_id,created_at desc);
alter table public.team_invitations enable row level security;
create policy team_invitations_admin_read on public.team_invitations for select to authenticated
 using (public.is_admin(organization_id));
revoke all on public.team_invitations from anon,authenticated;
grant select on public.team_invitations to authenticated;

create or replace function public.create_team_invitation(
 p_organization_id uuid,p_email text,p_name text,p_position text)
returns table(invitation_id uuid, invitation_token text)
language plpgsql security definer set search_path=''
as $$
declare v_token text; v_invite uuid; v_email text;
begin
 if auth.uid() is null or not public.is_admin(p_organization_id) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 v_email:=lower(btrim(p_email));
 if char_length(v_email) not between 5 and 254
    or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or char_length(btrim(p_name)) not between 2 and 120
    or char_length(btrim(p_position)) not between 2 and 100 then
  raise exception 'INVALID_INVITATION';
 end if;
 if exists(select 1 from public.memberships m
   join auth.users u on u.id=m.user_id
   where m.organization_id=p_organization_id and lower(u.email)=v_email) then
  raise exception 'ALREADY_MEMBER';
 end if;
 -- Supersede previous unused invitations to this address in this firm.
 update public.team_invitations
  set revoked_at=now()
  where organization_id=p_organization_id and lower(email)=v_email
    and accepted_at is null and revoked_at is null;
 v_token:=encode(extensions.gen_random_bytes(32),'hex');
 insert into public.team_invitations(
  organization_id,email,display_name,position,token_digest,invited_by)
 values(p_organization_id,v_email,btrim(p_name),btrim(p_position),
  encode(extensions.digest(v_token,'sha256'),'hex'),auth.uid())
 returning id into v_invite;
 return query select v_invite,v_token;
end $$;
revoke all on function public.create_team_invitation(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.create_team_invitation(uuid,text,text,text) to authenticated;

create or replace function public.accept_team_invitation(p_token text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_org uuid; v_id uuid; v_name text; v_pos text; v_email text;
declare v_is_confirmed boolean;
begin
 if auth.uid() is null or p_token is null or length(p_token)<>64
   or p_token !~ '^[a-f0-9]{64}$' then
  raise exception 'INVALID_INVITATION';
 end if;
 select lower(email), email_confirmed_at is not null into v_email,v_is_confirmed
 from auth.users where id=auth.uid();
 if coalesce(v_is_confirmed,false)=false then
  raise exception 'CONFIRM_EMAIL_FIRST';
 end if;
 select i.id,i.organization_id,i.display_name,i.position
   into v_id,v_org,v_name,v_pos
 from public.team_invitations i
 where i.token_digest=encode(extensions.digest(p_token,'sha256'),'hex')
  and i.revoked_at is null and i.accepted_at is null
  and i.expires_at>now() and lower(i.email)=v_email
 for update;
 if v_id is null then raise exception 'INVITATION_NOT_FOUND_OR_EXPIRED'; end if;
 if exists(select 1 from public.memberships where organization_id=v_org and user_id=auth.uid()) then
  raise exception 'ALREADY_MEMBER';
 end if;
 insert into public.memberships(organization_id,user_id,role)
 values(v_org,auth.uid(),'member');
 insert into public.team_profiles(organization_id,user_id,display_name,position)
 values(v_org,auth.uid(),v_name,v_pos);
 update public.team_invitations
  set accepted_by=auth.uid(),accepted_at=now()
 where id=v_id;
 return v_org;
end $$;
revoke all on function public.accept_team_invitation(text) from public,anon,authenticated;
grant execute on function public.accept_team_invitation(text) to authenticated;

create or replace function public.revoke_team_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
begin
 update public.team_invitations
 set revoked_at=now()
 where id=p_invitation_id and accepted_at is null and revoked_at is null
   and public.is_admin(organization_id);
 if not found then raise exception 'INVITATION_NOT_FOUND_OR_FORBIDDEN'; end if;
end $$;
revoke all on function public.revoke_team_invitation(uuid) from public,anon,authenticated;
grant execute on function public.revoke_team_invitation(uuid) to authenticated;

-- Only the manager creates and allocates tasks; employees only see/change
-- their own assignment's status, never reassign or alter title/deadline.
drop policy if exists task_insert on public.tasks;
create policy task_insert on public.tasks for insert to authenticated
 with check (public.is_admin(organization_id) and created_by=(select auth.uid()));
drop policy if exists task_read on public.tasks;
create policy task_read on public.tasks for select to authenticated
 using (public.is_admin(organization_id) or assignee_id=(select auth.uid()));
drop policy if exists task_update on public.tasks;
create policy task_update on public.tasks for update to authenticated
 using (public.is_admin(organization_id) or assignee_id=(select auth.uid()))
 with check (public.is_admin(organization_id) or assignee_id=(select auth.uid()));

create or replace function public.guard_team_task_update()
returns trigger language plpgsql set search_path=''
as $$
begin
 if public.is_admin(old.organization_id) then return new; end if;
 if old.assignee_id is distinct from auth.uid()
  or new.assignee_id is distinct from old.assignee_id
  or new.organization_id is distinct from old.organization_id
  or new.case_id is distinct from old.case_id
  or new.title is distinct from old.title
  or new.due_on is distinct from old.due_on
  or new.created_by is distinct from old.created_by
  or new.created_at is distinct from old.created_at then
   raise exception 'ONLY_OWN_TASK_STATUS' using errcode='42501';
 end if;
 return new;
end $$;
drop trigger if exists guard_team_task_update on public.tasks;
create trigger guard_team_task_update before update on public.tasks
 for each row execute function public.guard_team_task_update();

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
 insert into public.case_members(case_id,organization_id,user_id)
 values(p_case_id,p_organization_id,p_assignee_id)
 on conflict (case_id,user_id) do nothing;
 insert into public.tasks(organization_id,case_id,title,due_on,created_by,assignee_id)
 values(p_organization_id,p_case_id,btrim(p_title),p_due_on,auth.uid(),p_assignee_id)
 returning id into v_id;
 return v_id;
end $$;
revoke all on function public.create_team_task(uuid,uuid,text,date,uuid) from public,anon,authenticated;
grant execute on function public.create_team_task(uuid,uuid,text,date,uuid) to authenticated;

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
 insert into public.case_members(case_id,organization_id,user_id)
 values(v_case,v_org,p_assignee_id) on conflict (case_id,user_id) do nothing;
 update public.tasks set assignee_id=p_assignee_id,updated_at=now()
 where id=p_task_id;
end $$;
revoke all on function public.assign_team_task(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assign_team_task(uuid,uuid) to authenticated;

-- Manual private invoice/settlement register, NOT invoice issuance/KSeF.
create table public.billing_invoices (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 invoice_number text not null check (char_length(btrim(invoice_number)) between 1 and 80),
 customer_name text not null check (char_length(btrim(customer_name)) between 2 and 200),
 issue_date date not null,
 due_on date,
 currency text not null default 'PLN' check (currency in ('PLN','EUR','USD')),
 gross_amount numeric(14,2) not null check (gross_amount>0),
 amount_paid numeric(14,2) not null default 0 check (amount_paid>=0 and amount_paid<=gross_amount),
 notes text not null default '' check (char_length(notes)<=1500),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique (organization_id,invoice_number)
);
alter table public.billing_invoices enable row level security;
create policy billing_admin_select on public.billing_invoices for select to authenticated
 using (public.is_admin(organization_id));
create policy billing_admin_insert on public.billing_invoices for insert to authenticated
 with check (public.is_admin(organization_id) and created_by=(select auth.uid()));
create policy billing_admin_update on public.billing_invoices for update to authenticated
 using (public.is_admin(organization_id))
 with check (public.is_admin(organization_id));
create policy billing_admin_delete on public.billing_invoices for delete to authenticated
 using (public.is_admin(organization_id));
revoke all on public.billing_invoices from anon,authenticated;
grant select,insert,update,delete on public.billing_invoices to authenticated;
create index billing_invoices_org_issue on public.billing_invoices(organization_id,issue_date desc);

comment on table public.billing_invoices is 'Manager-only manual register. No PDF, KSeF, tax compliance or actual issuance.';
comment on table public.team_invitations is 'SHA256 invitation token hash only; shareable invite link is shown once to manager. No automatic email sending.';
