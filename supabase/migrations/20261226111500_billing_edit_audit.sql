-- LEXGO billing editing with audit trail; invoice drafts are NOT KSeF documents.

create table public.billing_invoice_change_log (
 id bigint generated always as identity primary key,
 organization_id uuid not null references public.organizations(id) on delete cascade,
 invoice_id uuid not null references public.billing_invoices(id) on delete cascade,
 changed_at timestamptz not null default now(),
 changed_by uuid references auth.users(id),
 previous_data jsonb not null,
 current_data jsonb not null
);
create index billing_change_log_by_invoice on public.billing_invoice_change_log(invoice_id,changed_at desc);
alter table public.billing_invoice_change_log enable row level security;
create policy billing_change_log_admin_read on public.billing_invoice_change_log
 for select to authenticated using (public.is_admin(organization_id));
revoke all on public.billing_invoice_change_log from anon,authenticated;
grant select on public.billing_invoice_change_log to authenticated;

-- Ordinary signed-in clients may change ledger entries, but NOT draft snapshots.
-- Drafts are changed through a dedicated admin-only, server-validated RPC.
drop policy if exists billing_admin_update on public.billing_invoices;
create policy billing_admin_update on public.billing_invoices for update to authenticated
 using (public.is_admin(organization_id) and source_type='manual')
 with check (public.is_admin(organization_id) and source_type='manual');

create or replace function public.billing_invoice_protect_update()
returns trigger language plpgsql set search_path=''
as $$
begin
 if new.id is distinct from old.id
  or new.organization_id is distinct from old.organization_id
  or new.created_by is distinct from old.created_by
  or new.created_at is distinct from old.created_at
  or new.source_type is distinct from old.source_type then
  raise exception 'INVOICE_IDENTITY_IMMUTABLE' using errcode='42501';
 end if;
 if old.source_type='manual' and new.draft_content is distinct from old.draft_content then
  raise exception 'MANUAL_RECORD_CANNOT_BE_DRAFT' using errcode='42501';
 end if;
 if old.source_type='draft' and (
   new.invoice_number is distinct from old.invoice_number
   or new.amount_paid is distinct from old.amount_paid
   or new.currency is distinct from old.currency
   or new.created_by is distinct from old.created_by) then
  raise exception 'DRAFT_REFERENCE_IMMUTABLE' using errcode='42501';
 end if;
 new.updated_at:=clock_timestamp();
 return new;
end $$;

create or replace function public.billing_invoice_record_change()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 insert into public.billing_invoice_change_log(
   organization_id,invoice_id,changed_by,previous_data,current_data)
 values(old.organization_id,old.id,(select auth.uid()),to_jsonb(old),to_jsonb(new));
 return new;
end $$;
create trigger billing_invoice_protect
before update on public.billing_invoices for each row
execute function public.billing_invoice_protect_update();
create trigger billing_invoice_audit
after update on public.billing_invoices for each row
execute function public.billing_invoice_record_change();

create or replace function public.update_billing_invoice_draft(
 p_organization_id uuid,p_invoice_id uuid,p_expected_updated_at timestamptz,p_payload jsonb
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_existing public.billing_invoices%rowtype;
declare v_seller public.billing_seller_profiles%rowtype;
declare v_items jsonb;v_item jsonb;v_normalized_items jsonb:='[]'::jsonb;
declare v_amount numeric(14,2):=0;v_net numeric;v_tax numeric;
declare v_qty numeric;v_unit numeric;v_rate numeric;v_vat text;
declare v_buyer text;v_addr text;v_nip text;v_notes text;v_payment text;
declare v_date date;v_sale date;v_due date;v_snapshot jsonb;
begin
 if (select auth.uid()) is null or not public.is_admin(p_organization_id) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 select * into v_existing from public.billing_invoices
   where id=p_invoice_id and organization_id=p_organization_id and source_type='draft'
   for update;
 if not found then raise exception 'DRAFT_NOT_FOUND';end if;
 if p_expected_updated_at is null or v_existing.updated_at is distinct from p_expected_updated_at then
  raise exception 'DRAFT_CHANGED_REFRESH_REQUIRED';end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then
  raise exception 'INVALID_DRAFT';end if;
 select * into v_seller from public.billing_seller_profiles
   where organization_id=p_organization_id;
 if not found then raise exception 'SELLER_PROFILE_REQUIRED';end if;
 v_buyer:=btrim(coalesce(p_payload->>'buyer_name',''));
 v_addr:=btrim(coalesce(p_payload->>'buyer_address',''));
 v_nip:=btrim(coalesce(p_payload->>'buyer_nip',''));
 v_notes:=coalesce(p_payload->>'notes','');
 v_payment:=coalesce(p_payload->>'payment_method','');
 if length(v_buyer) not between 2 and 200 or length(v_addr) not between 5 and 500
  then raise exception 'BUYER_DATA_INVALID';end if;
 if v_nip<>'' and v_nip !~ '^[0-9]{10}$'
  then raise exception 'BUYER_NIP_INVALID';end if;
 if length(v_notes)>1500 then raise exception 'NOTES_TOO_LONG';end if;
 if v_payment not in ('przelew','gotówka','karta') then
  raise exception 'INVALID_PAYMENT_METHOD';end if;
 begin
  v_date:=(p_payload->>'issue_date')::date;
  v_sale:=(p_payload->>'sale_date')::date;
  v_due:=(p_payload->>'due_on')::date;
 exception when others then raise exception 'DATES_INVALID';end;
 if v_date is null or v_sale is null or v_due is null
  or extract(year from v_date) not between 2020 and 2100 then
  raise exception 'DATES_INVALID';end if;
 v_items:=p_payload->'items';
 if jsonb_typeof(v_items) is distinct from 'array' then
  raise exception 'ITEMS_REQUIRED';end if;
 if jsonb_array_length(v_items) not between 1 and 30 then
  raise exception 'ITEMS_REQUIRED';end if;
 for v_item in select value from jsonb_array_elements(v_items) loop
  if jsonb_typeof(v_item) is distinct from 'object' or
   length(btrim(coalesce(v_item->>'description',''))) not between 2 and 250
    then raise exception 'ITEM_DESCRIPTION_INVALID';end if;
  v_vat:=v_item->>'vat';
  if v_vat is null or v_vat not in ('23','8','5','0','zw') then
   raise exception 'INVALID_VAT_RATE';end if;
  if v_vat in ('0','zw') and
   length(btrim(coalesce(v_item->>'vat_basis','')))<5 then
   raise exception 'VAT_BASIS_REQUIRED';end if;
  begin
   v_qty:=(v_item->>'quantity')::numeric;
   v_unit:=(v_item->>'unit_net')::numeric;
  exception when others then raise exception 'ITEM_NUMBERS_INVALID';end;
  if v_qty is null or v_qty<=0 or v_qty>100000 or
   v_qty<>round(v_qty,3) or v_unit is null or v_unit<0 or v_unit>10000000 or
   v_unit<>round(v_unit,2) then raise exception 'ITEM_NUMBERS_INVALID';end if;
  v_net:=round(v_qty*v_unit,2);
  v_rate:=case v_vat when '23' then 23 when '8' then 8 when '5' then 5 else 0 end;
  v_tax:=round(v_net*v_rate/100,2);
  v_amount:=v_amount+v_net+v_tax;
  v_normalized_items:=v_normalized_items||jsonb_build_array(
   jsonb_build_object(
    'description',btrim(v_item->>'description'),
    'quantity',v_qty::text,
    'unit_net',v_unit::text,
    'vat',v_vat,
    'vat_basis',coalesce(v_item->>'vat_basis','')
   )
  );
 end loop;
 if v_amount<=0 or v_amount>999999999 then raise exception 'INVALID_TOTAL';end if;
 v_snapshot:=jsonb_build_object(
  'buyer_name',v_buyer,'buyer_address',v_addr,'buyer_nip',v_nip,
  'issue_date',v_date,'sale_date',v_sale,'due_on',v_due,
  'payment_method',v_payment,'notes',v_notes,
  'items',v_normalized_items,
  'seller',jsonb_build_object('legal_name',v_seller.legal_name,
   'address',v_seller.address,'nip',v_seller.nip,'bank_account',v_seller.bank_account),
  'version',coalesce((v_existing.draft_content->>'version')::integer,1)+1,
  'document_status','draft_not_issued',
  'gross_amount',v_amount
 );
 update public.billing_invoices set
  customer_name=v_buyer,issue_date=v_date,due_on=v_due,
  gross_amount=v_amount,notes=v_notes,draft_content=v_snapshot
 where id=p_invoice_id and organization_id=p_organization_id and source_type='draft';
 return p_invoice_id;
end $$;
revoke all on function public.update_billing_invoice_draft(uuid,uuid,timestamptz,jsonb)
 from public,anon,authenticated;
grant execute on function public.update_billing_invoice_draft(uuid,uuid,timestamptz,jsonb)
 to authenticated;

comment on table public.billing_invoice_change_log is
 'Immutable history of edits to register entries and non-issued invoice drafts; readable only by firm admins.';
comment on function public.update_billing_invoice_draft(uuid,uuid,timestamptz,jsonb) is
 'Edits a draft only, with recomputation and optimistic concurrency. Does not issue invoice or submit KSeF.';
