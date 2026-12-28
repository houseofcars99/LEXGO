revoke all on public.ai_case_source_pages from public,anon,authenticated;
grant select,insert on public.ai_case_source_pages to authenticated;
revoke all on public.ai_case_source_documents from public,anon,authenticated;
grant select,insert,delete on public.ai_case_source_documents to authenticated;
