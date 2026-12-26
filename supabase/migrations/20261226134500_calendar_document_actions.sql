-- LEXGO: team/personal calendar events and document response deadlines.
-- Dates recorded by users and extracted suggestions are NOT automatically confirmed.
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  case_id uuid references public.cases(id) on delete set null,
  source_document_id uuid unique references public.case_documents(id) on delete cascade,
  event_type text not null default 'personal' check (event_type in ('personal','team','document')),
  title text not null check (char_length(btrim(title)) between 3 and 180),
  due_on date not null,
  received_on date,
  notes text not null default '' check (char_length(notes)<=1500),
  review_status text not null default 'needs_review'
    check (review_status in ('needs_review','confirmed')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_document_source_kind check (
    (source_document_id is not null and event_type='document')
    or (source_document_id is null and event_type in ('personal','team'))
  )
);
create index calendar_events_org_due on public.calendar_events(organization_id,due_on);
create index calendar_events_created_by on public.calendar_events(created_by,due_on);
alter table public.calendar_events enable row level security;
create policy calendar_events_read on public.calendar_events for select to authenticated
 using (public.is_member(organization_id)
   and (event_type in ('team','document') or created_by=(select auth.uid())));
create policy calendar_events_insert on public.calendar_events for insert to authenticated
 with check (public.is_member(organization_id)
   and created_by=(select auth.uid())
   and event_type in ('personal','team') and source_document_id is null);
create policy calendar_events_update on public.calendar_events for update to authenticated
 using (public.is_member(organization_id) and event_type<>'document'
   and (created_by=(select auth.uid()) or public.is_admin(organization_id)))
 with check (public.is_member(organization_id) and event_type<>'document'
   and (created_by=(select auth.uid()) or public.is_admin(organization_id)));
create policy calendar_events_delete on public.calendar_events for delete to authenticated
 using (public.is_member(organization_id) and event_type<>'document'
   and (created_by=(select auth.uid()) or public.is_admin(organization_id)));
revoke all on public.calendar_events from anon,authenticated;
grant select,insert,update,delete on public.calendar_events to authenticated;

create or replace function public.calendar_event_guard()
returns trigger language plpgsql set search_path=''
as $$
begin
 if new.case_id is not null and not exists(
   select 1 from public.cases c where c.id=new.case_id and c.organization_id=new.organization_id
 ) then raise exception 'CALENDAR_CASE_OUTSIDE_ORGANIZATION' using errcode='23514';end if;
 if new.event_type='document' and
   (pg_trigger_depth()<2 or current_setting('app.lexgo_document_sync',true) is distinct from 'yes')
 then raise exception 'DOCUMENT_CALENDAR_EVENT_IMMUTABLE' using errcode='42501';end if;
 if tg_op='UPDATE' then
   if (new.id,new.organization_id,new.created_by,new.source_document_id,new.event_type,new.created_at)
      is distinct from (old.id,old.organization_id,old.created_by,old.source_document_id,old.event_type,old.created_at)
   then raise exception 'CALENDAR_EVENT_IDENTITY_IMMUTABLE' using errcode='42501';end if;
   if new.due_on is distinct from old.due_on and new.review_status='confirmed' then
     new.review_status:='needs_review';
   end if;
   new.updated_at:=now();
 end if;
 return new;
end $$;
create trigger calendar_event_guard_insert before insert on public.calendar_events
 for each row execute function public.calendar_event_guard();
create trigger calendar_event_guard_update before update on public.calendar_events
 for each row execute function public.calendar_event_guard();

alter table public.case_documents
 add column if not exists action_title text,
 add column if not exists action_due_on date,
 add column if not exists action_received_on date,
 add column if not exists action_note text not null default '',
 add column if not exists action_review_status text not null default 'needs_review';

alter table public.case_documents add constraint case_document_action_valid check (
 (action_title is null or char_length(btrim(action_title)) between 3 and 180)
 and char_length(action_note)<=1500
 and action_review_status in ('needs_review','confirmed')
 and (action_due_on is null or action_title is not null)
);

-- Uploaded document metadata is editable by its author and office admins
-- after upload, without granting any rights to replace the underlying file.
create policy case_documents_action_edit on public.case_documents for update to authenticated
 using (public.is_member(organization_id) and status='ready'
  and (created_by=(select auth.uid()) or public.is_admin(organization_id)))
 with check (public.is_member(organization_id) and status='ready'
  and (created_by=(select auth.uid()) or public.is_admin(organization_id)));

create or replace function public.case_document_action_guard()
returns trigger language plpgsql set search_path=''
as $$
begin
 if new.action_due_on is distinct from old.action_due_on then
   new.action_review_status:='needs_review';
 end if;
 return new;
end $$;
create trigger case_document_action_guard_update
 before update on public.case_documents for each row
 execute function public.case_document_action_guard();

-- Synchronize the document's action date into the shared team calendar.
-- The event and document status are written in one transaction.
create or replace function public.sync_document_action_calendar()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if new.status<>'ready' then return new;end if;
 perform set_config('app.lexgo_document_sync','yes',true);
 if new.action_due_on is null then
   delete from public.calendar_events where source_document_id=new.id;
 else
   insert into public.calendar_events(
    organization_id,case_id,source_document_id,event_type,title,due_on,received_on,
    notes,review_status,created_by
   ) values (
    new.organization_id,new.case_id,new.id,'document',new.action_title,
    new.action_due_on,new.action_received_on,new.action_note,
    new.action_review_status,new.created_by
   )
   on conflict (source_document_id) do update set
    title=excluded.title,due_on=excluded.due_on,
    received_on=excluded.received_on,notes=excluded.notes,
    review_status=excluded.review_status,updated_at=now();
 end if;
 perform set_config('app.lexgo_document_sync','',true);
 return new;
end $$;
create trigger case_document_calendar_sync
 after insert or update of status,action_title,action_due_on,action_received_on,action_note,action_review_status
 on public.case_documents for each row execute function public.sync_document_action_calendar();

comment on table public.calendar_events is 'Manual personal/team events and document response dates; task deadlines shown from tasks separately.';
comment on column public.case_documents.action_due_on is 'User-entered or human-verified response date; automatic guesses remain unconfirmed.';
comment on column public.case_documents.action_received_on is 'Declared actual document service/receipt date, not presumed from document creation.';
