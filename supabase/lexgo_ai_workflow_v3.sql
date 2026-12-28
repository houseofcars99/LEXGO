-- New workflows only. Existing v1/v2 runs retain their stages and results.
alter table public.ai_draft_runs drop constraint ai_draft_runs_workflow_version_check;
alter table public.ai_draft_runs add constraint ai_draft_runs_workflow_version_check check (workflow_version in (1,2,3));
