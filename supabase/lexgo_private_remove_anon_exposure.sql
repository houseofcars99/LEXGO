-- Remove unnecessary anonymous Data API exposure; preserve signed-in and server usage.
revoke all on table public.calendar_preferences,public.task_archive,public.task_review_events,public.task_reviews from anon;
revoke execute on function public.billing_invoice_record_change() from public,anon;
grant execute on function public.billing_invoice_record_change() to authenticated,service_role;
revoke execute on function public.finalize_task_review(uuid,text,text) from public,anon;
grant execute on function public.finalize_task_review(uuid,text,text) to authenticated,service_role;
revoke execute on function public.manage_task_case_access() from public,anon;
grant execute on function public.manage_task_case_access() to authenticated,service_role;
revoke execute on function public.review_submitted_task(uuid,text,text) from public,anon;
grant execute on function public.review_submitted_task(uuid,text,text) to authenticated,service_role;
revoke execute on function public.submit_task_for_review(uuid,text) from public,anon;
grant execute on function public.submit_task_for_review(uuid,text) to authenticated,service_role;
revoke execute on function public.sync_document_action_calendar() from public,anon;
grant execute on function public.sync_document_action_calendar() to authenticated,service_role;
