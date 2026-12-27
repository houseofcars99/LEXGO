alter table public.ai_draft_runs drop constraint if exists ai_draft_runs_source_text_check;
alter table public.ai_draft_runs add constraint ai_draft_runs_source_text_check
check (char_length(btrim(source_text)) between 30 and 120000);
comment on column public.ai_draft_runs.source_text is 'User-approved case material, up to 120k characters; imported from local PDF/DOCX text layer with explicit consent.';
