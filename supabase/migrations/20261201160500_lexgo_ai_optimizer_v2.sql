-- LEXGO AI v2, additive migration: preserves legacy five-stage runs.
alter table public.ai_draft_runs
  drop constraint if exists ai_draft_runs_mode_check;
alter table public.ai_draft_runs
  add constraint ai_draft_runs_mode_check
  check (mode in ('premium','fast','standard','deep'));
alter table public.ai_draft_runs
  add column if not exists workflow_version smallint not null default 1
    check (workflow_version in (1,2));

-- Reusable, explicitly approved manual case notes.
-- No automatic extraction or sending documents from Storage.
create table public.ai_case_context (
  case_id uuid primary key,
  organization_id uuid not null,
  context_text text not null check (char_length(btrim(context_text)) between 30 and 20000),
  cited_sources text not null default '' check (char_length(cited_sources) <= 4000),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  foreign key (case_id,organization_id)
    references public.cases(id,organization_id) on delete cascade
);
alter table public.ai_case_context enable row level security;
create policy ai_context_read on public.ai_case_context for select to authenticated
  using (public.can_access_case(case_id));
create policy ai_context_write on public.ai_case_context for insert to authenticated
  with check (public.is_admin(organization_id)
    and updated_by=(select auth.uid())
    and public.can_access_case(case_id));
create policy ai_context_update on public.ai_case_context for update to authenticated
  using (public.is_admin(organization_id) and public.can_access_case(case_id))
  with check (public.is_admin(organization_id)
    and updated_by=(select auth.uid())
    and public.can_access_case(case_id));
revoke all on public.ai_case_context from anon, authenticated;
grant select,insert,update on public.ai_case_context to authenticated;

-- Model-metering events are created ONLY by the Edge Function.
-- "estimated_cost_usd" is an indicative standard text-token estimate,
-- not the provider invoice; rates and cache-write policies can change.
create table public.ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  case_id uuid not null,
  run_id uuid not null references public.ai_draft_runs(id) on delete restrict,
  revision_id uuid,
  created_by uuid not null references auth.users(id),
  stage_key text not null check (stage_key ~ '^[a-z_]{3,30}$'),
  model text not null check (length(model) between 2 and 80),
  input_tokens int not null default 0 check (input_tokens>=0),
  cached_input_tokens int not null default 0 check (cached_input_tokens>=0 and cached_input_tokens<=input_tokens),
  output_tokens int not null default 0 check (output_tokens>=0),
  reasoning_tokens int not null default 0 check (reasoning_tokens>=0 and reasoning_tokens<=output_tokens),
  estimated_cost_usd numeric(12,6) not null default 0 check (estimated_cost_usd>=0),
  estimate_available boolean not null default true,
  pricing_basis text not null default 'standard-2026-12-01',
  created_at timestamptz not null default now(),
  foreign key (case_id,organization_id) references public.cases(id,organization_id)
);
create index ai_usage_by_org_month on public.ai_usage_events(organization_id,created_at desc);
create index ai_usage_by_run on public.ai_usage_events(run_id,created_at);
alter table public.ai_usage_events enable row level security;
create policy ai_usage_read on public.ai_usage_events for select to authenticated
  using (public.can_access_case(case_id)
    and (created_by=(select auth.uid()) or public.is_admin(organization_id)));
revoke all on public.ai_usage_events from anon,authenticated;
grant select on public.ai_usage_events to authenticated;

-- Immutable revision history: only server inserts and changes results.
create table public.ai_draft_revisions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  case_id uuid not null,
  run_id uuid not null references public.ai_draft_runs(id) on delete restrict,
  created_by uuid not null references auth.users(id),
  original_excerpt text not null check (char_length(original_excerpt) between 30 and 3000),
  instruction text not null check (char_length(btrim(instruction)) between 10 and 1500),
  replacement text,
  state text not null default 'running' check (state in ('running','complete','error')),
  last_error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (case_id,organization_id) references public.cases(id,organization_id)
);
create index ai_revisions_run_created on public.ai_draft_revisions(run_id,created_at desc);
alter table public.ai_draft_revisions enable row level security;
create policy ai_revisions_read on public.ai_draft_revisions for select to authenticated
  using (created_by=(select auth.uid()) and public.can_access_case(case_id));
revoke all on public.ai_draft_revisions from anon,authenticated;
grant select on public.ai_draft_revisions to authenticated;

alter table public.ai_usage_events
 add constraint ai_usage_revision_fk foreign key (revision_id)
 references public.ai_draft_revisions(id) on delete restrict;

comment on table public.ai_case_context is 'Manual case summary for internal test only. Does not read Storage. Client admin-controlled.';
comment on table public.ai_usage_events is 'Server-written token usage and approximate USD standard-pricing, not invoice. No client INSERT/UPDATE.';
comment on table public.ai_draft_revisions is 'Server-written excerpt revision proposals, preserving original AI draft.';
