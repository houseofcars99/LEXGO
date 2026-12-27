-- LEXGO AI prepaid budget. One wallet per organization; USD micro-units (1 USD = 1,000,000).
-- No default credits; funds are granted only by server/operator upon verified payment.
create table if not exists public.ai_budget_wallets (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 available_micro_usd bigint not null default 0 check (available_micro_usd>=0),
 monthly_limit_micro_usd bigint not null default 0 check (monthly_limit_micro_usd>=0),
 enabled boolean not null default false,
 updated_at timestamptz not null default now()
);
create table if not exists public.ai_budget_reservations (
 id uuid primary key,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 operation_key text not null check(length(operation_key) between 5 and 180),
 reserved_micro_usd bigint not null check(reserved_micro_usd>0),
 captured_micro_usd bigint,
 overrun_micro_usd bigint not null default 0 check(overrun_micro_usd>=0),
 state text not null default 'reserved' check(state in ('reserved','captured','canceled','uncertain')),
 created_at timestamptz not null default now(),
 settled_at timestamptz,
 check(captured_micro_usd is null or (captured_micro_usd>=0 and captured_micro_usd<=reserved_micro_usd))
);
create index if not exists ai_budget_reservations_by_org_month
 on public.ai_budget_reservations(organization_id,created_at desc);
create unique index if not exists ai_budget_reservations_active_operation
 on public.ai_budget_reservations(organization_id,operation_key) where state in ('reserved','uncertain');
create table if not exists public.ai_budget_grants (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 external_ref text not null unique check(length(external_ref) between 6 and 180),
 granted_micro_usd bigint not null check(granted_micro_usd>0),
 note text not null default '',
 created_at timestamptz not null default now()
);
create index if not exists ai_budget_grants_by_org on public.ai_budget_grants(organization_id,created_at desc);
alter table public.ai_budget_wallets enable row level security;
alter table public.ai_budget_reservations enable row level security;
alter table public.ai_budget_grants enable row level security;
drop policy if exists ai_budget_wallets_member_read on public.ai_budget_wallets;
create policy ai_budget_wallets_member_read on public.ai_budget_wallets for select to authenticated
 using (public.is_member(organization_id));
drop policy if exists ai_budget_reservations_admin_read on public.ai_budget_reservations;
create policy ai_budget_reservations_admin_read on public.ai_budget_reservations for select to authenticated
 using (public.is_admin(organization_id));
drop policy if exists ai_budget_grants_admin_read on public.ai_budget_grants;
create policy ai_budget_grants_admin_read on public.ai_budget_grants for select to authenticated
 using (public.is_admin(organization_id));
revoke all on public.ai_budget_wallets,public.ai_budget_reservations,public.ai_budget_grants from public,anon,authenticated;
grant select on public.ai_budget_wallets,public.ai_budget_reservations,public.ai_budget_grants to authenticated;

-- Called only by trusted server service_role, never by browser sessions.
create or replace function public.ai_budget_reserve(
 p_org uuid,p_reservation uuid,p_operation text,p_amount bigint
) returns boolean language plpgsql security definer set search_path='' as $$
declare w public.ai_budget_wallets%rowtype; used bigint;
begin
 if p_org is null or p_reservation is null or length(trim(coalesce(p_operation,'')))<5
    or p_amount is null or p_amount<=0 or p_amount>100000000 then
   raise exception 'INVALID_BUDGET_RESERVATION';
 end if;
 insert into public.ai_budget_wallets(organization_id) values(p_org)
   on conflict(organization_id) do nothing;
 select * into w from public.ai_budget_wallets where organization_id=p_org for update;
 if not w.enabled or w.available_micro_usd<p_amount or w.monthly_limit_micro_usd<p_amount then
   return false;
 end if;
 select coalesce(sum(case when state='captured' then captured_micro_usd else reserved_micro_usd end),0)
 into used from public.ai_budget_reservations
 where organization_id=p_org and created_at>=date_trunc('month',now())
 and state in ('reserved','captured','uncertain');
 if used+p_amount>w.monthly_limit_micro_usd then return false; end if;
 insert into public.ai_budget_reservations(id,organization_id,operation_key,reserved_micro_usd)
 values(p_reservation,p_org,trim(p_operation),p_amount);
 update public.ai_budget_wallets
 set available_micro_usd=available_micro_usd-p_amount,updated_at=now()
 where organization_id=p_org;
 return true;
end $$;

create or replace function public.ai_budget_capture(
 p_reservation uuid,p_actual bigint
) returns boolean language plpgsql security definer set search_path='' as $$
declare r public.ai_budget_reservations%rowtype; charge bigint;
begin
 if p_actual is null or p_actual<0 then raise exception 'INVALID_CAPTURE_AMOUNT'; end if;
 select * into r from public.ai_budget_reservations where id=p_reservation for update;
 if not found then raise exception 'UNKNOWN_RESERVATION'; end if;
 if r.state='captured' then return r.captured_micro_usd=least(p_actual,r.reserved_micro_usd); end if;
 if r.state<>'reserved' then return false; end if;
 charge:=least(p_actual,r.reserved_micro_usd);
 update public.ai_budget_reservations
 set state='captured',captured_micro_usd=charge,
 overrun_micro_usd=greatest(0,p_actual-r.reserved_micro_usd),settled_at=now()
 where id=p_reservation;
 update public.ai_budget_wallets
 set available_micro_usd=available_micro_usd+(r.reserved_micro_usd-charge),updated_at=now()
 where organization_id=r.organization_id;
 return true;
end $$;

create or replace function public.ai_budget_cancel(p_reservation uuid)
 returns boolean language plpgsql security definer set search_path='' as $$
declare r public.ai_budget_reservations%rowtype;
begin
 select * into r from public.ai_budget_reservations where id=p_reservation for update;
 if not found then return false; end if;
 if r.state='canceled' then return true; end if;
 if r.state<>'reserved' then return false; end if;
 update public.ai_budget_reservations set state='canceled',settled_at=now() where id=p_reservation;
 update public.ai_budget_wallets
 set available_micro_usd=available_micro_usd+r.reserved_micro_usd,updated_at=now()
 where organization_id=r.organization_id;
 return true;
end $$;

-- Network timeout / unknown provider response: preserve reserved funds for reconciliation.
create or replace function public.ai_budget_mark_uncertain(p_reservation uuid)
 returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.ai_budget_reservations set state='uncertain',settled_at=now()
 where id=p_reservation and state='reserved';
 return found;
end $$;

-- Operator-side verified purchase grant; external_ref provides webhook idempotency.
-- Call from a trusted payment handler only. No public credit-granting API.
create or replace function public.ai_budget_credit(
 p_org uuid,p_amount bigint,p_external_ref text,p_monthly_limit bigint,p_note text default ''
) returns boolean language plpgsql security definer set search_path='' as $$
declare added uuid;
begin
 if p_org is null or p_amount is null or p_amount<=0 or p_amount>100000000000
  or p_monthly_limit is null or p_monthly_limit<=0
  or length(trim(coalesce(p_external_ref,'')))<6
  or length(coalesce(p_note,''))>300 then raise exception 'INVALID_CREDIT'; end if;
 insert into public.ai_budget_wallets(organization_id) values(p_org)
   on conflict(organization_id) do nothing;
 perform 1 from public.ai_budget_wallets where organization_id=p_org for update;
 insert into public.ai_budget_grants(organization_id,external_ref,granted_micro_usd,note)
 values(p_org,trim(p_external_ref),p_amount,trim(coalesce(p_note,'')))
 on conflict(external_ref) do nothing returning id into added;
 if added is null then return false; end if;
 update public.ai_budget_wallets
 set available_micro_usd=available_micro_usd+p_amount,
     monthly_limit_micro_usd=p_monthly_limit,enabled=true,updated_at=now()
 where organization_id=p_org;
 return true;
end $$;

revoke all on function public.ai_budget_reserve(uuid,uuid,text,bigint),
 public.ai_budget_capture(uuid,bigint),public.ai_budget_cancel(uuid),
 public.ai_budget_mark_uncertain(uuid),
 public.ai_budget_credit(uuid,bigint,text,bigint,text)
 from public,anon,authenticated;
grant execute on function public.ai_budget_reserve(uuid,uuid,text,bigint),
 public.ai_budget_capture(uuid,bigint),public.ai_budget_cancel(uuid),
 public.ai_budget_mark_uncertain(uuid),
 public.ai_budget_credit(uuid,bigint,text,bigint,text)
 to service_role;
comment on table public.ai_budget_wallets is 'Prepaid cost budget for OpenAI usage, USD micro-units. Zero credit and disabled by default.';
