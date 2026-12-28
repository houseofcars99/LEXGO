-- Archive own drafts without deleting usage, edits, or case files.
alter table public.ai_draft_runs add column if not exists archived_at timestamptz;
grant update (archived_at) on public.ai_draft_runs to authenticated;
create policy ai_runs_archive_own on public.ai_draft_runs for update to authenticated
using (created_by = (select auth.uid()) and public.can_access_case(case_id) and state <> 'running')
with check (created_by = (select auth.uid()) and public.can_access_case(case_id) and state <> 'running');
