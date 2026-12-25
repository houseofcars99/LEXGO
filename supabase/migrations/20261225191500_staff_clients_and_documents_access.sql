-- LEXGO 2026-12-25: kancelaria-wide client and document access for staff.
-- Every firm member can read, create and edit client records;
-- list all cases so that the Documents module can display the entire firm's files;
-- upload/download PDF/DOCX for any firm case.
-- Billing remains strictly admin-only; tasks remain per assignee.

-- Enforce that every client always stays in its own organization.
-- Existing clients_protect_ownership trigger already freezes id, organization_id,
-- created_by, created_at during updates. Keep it unchanged.
drop policy if exists clients_admin_read on public.clients;
drop policy if exists clients_admin_insert on public.clients;
drop policy if exists clients_admin_update on public.clients;
drop policy if exists clients_team_read on public.clients;
drop policy if exists clients_team_insert on public.clients;
drop policy if exists clients_team_update on public.clients;

create policy clients_team_read on public.clients for select to authenticated
  using (public.is_member(organization_id));
create policy clients_team_insert on public.clients for insert to authenticated
  with check (public.is_member(organization_id) and created_by=(select auth.uid()));
create policy clients_team_update on public.clients for update to authenticated
  using (public.is_member(organization_id))
  with check (public.is_member(organization_id));

-- Needed to choose a case when browsing or uploading firm-wide documents.
-- Mutating cases remains admin-only through existing insert/update policies.
drop policy if exists case_read on public.cases;
create policy case_read on public.cases for select to authenticated
  using (public.is_member(organization_id));

-- Document metadata is visible firm-wide. Only upload creator can finalize
-- their pending upload; no cross-user mutation or delete grant is added.
drop policy if exists case_documents_select on public.case_documents;
create policy case_documents_select on public.case_documents for select to authenticated
  using (public.is_member(organization_id)
    and (status='ready' or created_by=(select auth.uid())));

drop policy if exists case_documents_insert on public.case_documents;
create policy case_documents_insert on public.case_documents for insert to authenticated
  with check (public.is_member(organization_id)
    and created_by=(select auth.uid()) and status='pending');

drop policy if exists case_documents_complete on public.case_documents;
create policy case_documents_complete on public.case_documents for update to authenticated
  using (public.is_member(organization_id)
    and created_by=(select auth.uid()) and status='pending')
  with check (public.is_member(organization_id)
    and created_by=(select auth.uid()) and status='ready');

-- Private Storage bucket. Link each object to its database metadata record;
-- do not grant anonymous access or bypass row-level checks.
drop policy if exists lexgo_case_documents_storage_select on storage.objects;
create policy lexgo_case_documents_storage_select on storage.objects
  for select to authenticated using (
    bucket_id='lexgo-case-documents'
    and exists (
      select 1 from public.case_documents d
      where d.storage_path=storage.objects.name
        and public.is_member(d.organization_id)
        and (d.status='ready' or
          (d.status='pending' and d.created_by=(select auth.uid())))
    )
  );

drop policy if exists lexgo_case_documents_storage_insert on storage.objects;
create policy lexgo_case_documents_storage_insert on storage.objects
  for insert to authenticated with check (
    bucket_id='lexgo-case-documents'
    and exists (
      select 1 from public.case_documents d
      where d.storage_path=storage.objects.name
        and public.is_member(d.organization_id)
        and d.status='pending'
        and d.created_by=(select auth.uid())
    )
  );

-- Billing intentionally untouched: billing_admin_* policies still require is_admin.
-- Employees cannot read or edit other employees' tasks; task_* policies untouched.
