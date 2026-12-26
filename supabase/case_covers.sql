-- Case cover metadata, applied to LEXGO Supabase as case_covers_court_and_type.
-- Run only once after the base schema when provisioning a new environment.
alter table public.cases
 add column if not exists court_name text not null default '',
 add column if not exists case_type text not null default 'civil';
alter table public.cases drop constraint if exists cases_court_name_length;
alter table public.cases add constraint cases_court_name_length check(length(court_name)<=240);
alter table public.cases drop constraint if exists cases_case_type_values;
alter table public.cases add constraint cases_case_type_values
 check(case_type in ('civil','criminal','commercial','family','labor','administrative','enforcement','other'));
