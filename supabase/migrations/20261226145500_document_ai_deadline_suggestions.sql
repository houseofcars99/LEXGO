-- LEXGO AI document deadline insights. Persist only the validated short result,
-- not the original PDF/DOCX content or the full OpenAI response.
create table public.document_ai_deadline_suggestions (
 id uuid primary key default gen_random_uuid(),
 document_id uuid not null unique references public.case_documents(id) on delete cascade,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 created_by uuid not null references auth.users(id),
 model text not null,
 service_date date,
 result jsonb not null check (jsonb_typeof(result)='object' and pg_column_size(result)<=16384),
 external_processing_consent boolean not null default true check(external_processing_consent),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index document_ai_deadline_suggestions_recent
 on public.document_ai_deadline_suggestions(created_by,updated_at desc);
alter table public.document_ai_deadline_suggestions enable row level security;
-- Follow document visibility and office boundaries, never cross tenant.
create policy document_ai_deadline_read on public.document_ai_deadline_suggestions
 for select to authenticated
 using (public.is_member(organization_id) and exists (
  select 1 from public.case_documents doc where
   doc.id=document_id and doc.organization_id=organization_id and doc.status='ready'
 ));
-- No client INSERT/UPDATE/DELETE: only the server-side authenticated, authorization-
-- checked Edge Function may write through its secret service key.
revoke all on public.document_ai_deadline_suggestions from public,anon,authenticated;
grant select on public.document_ai_deadline_suggestions to authenticated;
comment on table public.document_ai_deadline_suggestions is
 'Short, human-review-required AI suggestions after opt-in external processing; original document is never stored in this table.';
