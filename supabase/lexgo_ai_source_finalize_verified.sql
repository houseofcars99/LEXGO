-- Prevent callers declaring an incomplete import ready. Only verified finalize RPC may change state.
revoke update on public.ai_case_source_documents from authenticated;
create or replace function public.ai_finalize_case_source(p_document uuid,p_failed boolean default false)
 returns table(state text,indexed_count integer)
 language plpgsql security definer set search_path='' as $$
declare d public.ai_case_source_documents%rowtype; actual integer;
begin
 select * into d from public.ai_case_source_documents where id=p_document for update;
 if not found or d.uploaded_by<>auth.uid() or not public.can_access_case(d.case_id) then
  raise exception 'NOT_FOUND_OR_FORBIDDEN';
 end if;
 if d.state<>'indexing' then raise exception 'ALREADY_FINALIZED'; end if;
 select count(*) into actual from public.ai_case_source_pages where document_id=p_document;
 if not p_failed and (actual<>d.page_count or actual=0) then
  raise exception 'INCOMPLETE_IMPORT expected %, indexed %',d.page_count,actual;
 end if;
 update public.ai_case_source_documents
 set indexed_count=actual,state=case when p_failed then 'failed' else 'ready' end
 where id=p_document;
 return query select case when p_failed then 'failed' else 'ready' end,actual;
end $$;
revoke all on function public.ai_finalize_case_source(uuid,boolean) from public,anon;
grant execute on function public.ai_finalize_case_source(uuid,boolean) to authenticated;
