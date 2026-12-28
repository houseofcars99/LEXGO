-- Tenant boundary: a historical case assignment never grants access after membership is revoked.
create or replace function public.can_access_case(cid uuid, person uuid default auth.uid())
returns boolean language sql stable security definer set search_path to '' as $$
 select coalesce(person = (select auth.uid()),false)
 and exists (
 select 1 from public.cases c where c.id=cid
 and public.is_member(c.organization_id,person)
 and (public.is_admin(c.organization_id,person) or exists (
 select 1 from public.case_members cm where cm.case_id=cid and cm.organization_id=c.organization_id and cm.user_id=person
 )));
$$;
-- Restrictive policies are combined with existing permissive policies using AND.
-- No service-role credentials or case material are exposed to the client.
create policy lexgo_private_tenant_guard on public.ai_case_context as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));
create policy lexgo_private_tenant_guard on public.ai_case_source_documents as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));
create policy lexgo_private_tenant_guard on public.ai_case_source_pages as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));
create policy lexgo_private_tenant_guard on public.ai_draft_runs as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));
create policy lexgo_private_tenant_guard on public.ai_case_audit_jobs as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));
create policy lexgo_private_tenant_guard on public.ai_draft_revisions as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));
create policy lexgo_private_tenant_guard on public.ai_usage_events as restrictive for all to authenticated
using (public.is_member(organization_id) and public.can_access_case(case_id))
with check (public.is_member(organization_id) and public.can_access_case(case_id));

