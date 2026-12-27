alter table public.ai_edited_drafts add column if not exists content_html text not null default '';
alter table public.ai_edited_drafts drop constraint if exists ai_edited_drafts_html_length;
alter table public.ai_edited_drafts add constraint ai_edited_drafts_html_length check (char_length(content_html)<=160000);
create table if not exists public.ai_style_samples (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 source_run_id uuid not null,
 sample_text text not null check (char_length(trim(sample_text)) between 30 and 3000),
 approved boolean not null default false,
 active boolean not null default false,
 approved_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key (source_run_id,organization_id) references public.ai_draft_runs(id,organization_id) on delete cascade,
 constraint ai_style_samples_active_requires_approval check (not active or (approved and approved_at is not null))
);
create index if not exists ai_style_samples_lookup on public.ai_style_samples(organization_id,user_id,active,created_at desc);
alter table public.ai_style_samples enable row level security;
create policy ai_style_samples_select on public.ai_style_samples for select to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id));
create policy ai_style_samples_insert on public.ai_style_samples for insert to authenticated
 with check (user_id=(select auth.uid()) and public.is_member(organization_id)
 and approved=true and active=true and approved_at is not null
 and exists(select 1 from public.ai_draft_runs r where r.id=source_run_id and r.organization_id=ai_style_samples.organization_id and r.created_by=(select auth.uid()) and r.state='complete'));
create policy ai_style_samples_update on public.ai_style_samples for update to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id))
 with check (user_id=(select auth.uid()) and public.is_member(organization_id)
 and approved=true and approved_at is not null
 and exists(select 1 from public.ai_draft_runs r where r.id=source_run_id and r.organization_id=ai_style_samples.organization_id and r.created_by=(select auth.uid()) and r.state='complete'));
create policy ai_style_samples_delete on public.ai_style_samples for delete to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id));
revoke all on public.ai_style_samples from anon;
grant select,insert,update,delete on public.ai_style_samples to authenticated;
comment on table public.ai_style_samples is 'Author-approved anonymized writing excerpts, private per organization/user, used for prompt personalization only.';
