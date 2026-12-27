-- Personal style and edited AI documents, scoped by organization and author.
create table if not exists public.ai_writing_styles (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 style_rules text not null default '' check (char_length(style_rules)<=3000),
 style_example text not null default '' check (char_length(style_example)<=4000),
 active boolean not null default false,
 updated_at timestamptz not null default now(),
 primary key (organization_id,user_id)
);
create unique index if not exists ai_draft_runs_id_organization_unique on public.ai_draft_runs(id,organization_id);
create table if not exists public.ai_edited_drafts (
 run_id uuid primary key,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 content text not null check (char_length(content) between 1 and 60000),
 updated_at timestamptz not null default now(),
 foreign key (run_id,organization_id) references public.ai_draft_runs(id,organization_id) on delete cascade
);
create index if not exists ai_edited_drafts_org_user_updated on public.ai_edited_drafts(organization_id,user_id,updated_at desc);
alter table public.ai_writing_styles enable row level security;
alter table public.ai_edited_drafts enable row level security;

create policy ai_writing_styles_select on public.ai_writing_styles for select to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id));
create policy ai_writing_styles_insert on public.ai_writing_styles for insert to authenticated
 with check (user_id=(select auth.uid()) and public.is_member(organization_id));
create policy ai_writing_styles_update on public.ai_writing_styles for update to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id))
 with check (user_id=(select auth.uid()) and public.is_member(organization_id));
create policy ai_writing_styles_delete on public.ai_writing_styles for delete to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id));

create policy ai_edited_drafts_select on public.ai_edited_drafts for select to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id)
 and exists(select 1 from public.ai_draft_runs r where r.id=run_id and r.organization_id=ai_edited_drafts.organization_id and r.created_by=(select auth.uid())));
create policy ai_edited_drafts_insert on public.ai_edited_drafts for insert to authenticated
 with check (user_id=(select auth.uid()) and public.is_member(organization_id)
 and exists(select 1 from public.ai_draft_runs r where r.id=run_id and r.organization_id=ai_edited_drafts.organization_id and r.created_by=(select auth.uid()) and (r.responses ? 'drafter')));
create policy ai_edited_drafts_update on public.ai_edited_drafts for update to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id)
 and exists(select 1 from public.ai_draft_runs r where r.id=run_id and r.organization_id=ai_edited_drafts.organization_id and r.created_by=(select auth.uid())))
 with check (user_id=(select auth.uid()) and public.is_member(organization_id)
 and exists(select 1 from public.ai_draft_runs r where r.id=run_id and r.organization_id=ai_edited_drafts.organization_id and r.created_by=(select auth.uid()) and (r.responses ? 'drafter')));
create policy ai_edited_drafts_delete on public.ai_edited_drafts for delete to authenticated
 using (user_id=(select auth.uid()) and public.is_member(organization_id));

revoke all on public.ai_writing_styles,public.ai_edited_drafts from anon;
grant select,insert,update,delete on public.ai_writing_styles,public.ai_edited_drafts to authenticated;
comment on table public.ai_writing_styles is 'Optional lawyer-approved writing style, restricted to author within organization. Never use as model training.';
comment on table public.ai_edited_drafts is 'Human edited version of AI output; separate immutable AI result is preserved.';
