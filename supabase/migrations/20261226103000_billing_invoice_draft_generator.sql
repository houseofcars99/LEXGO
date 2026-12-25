-- LEXGO invoice preview / draft generator.
-- Drafts are NOT issued VAT invoices and are NOT submitted to KSeF.
-- Only firm admins can configure seller or save drafts. Existing billing register is preserved.

create table if not exists public.billing_seller_profiles (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  legal_name text not null check (char_length(btrim(legal_name)) between 2 and 200),
  address text not null check (char_length(btrim(address)) between 5 and 500),
  nip text not null check (nip ~ '^[0-9]{10}$'),
  bank_account text not null default '' check (char_length(bank_account)<=80),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.billing_seller_profiles enable row level security;
create policy billing_seller_admin_read on public.billing_seller_profiles for select to authenticated
 using (public.is_admin(organization_id));
create policy billing_seller_admin_insert on public.billing_seller_profiles for insert to authenticated
 with check (public.is_admin(organization_id) and updated_by=(select auth.uid()));
create policy billing_seller_admin_update on public.billing_seller_profiles for update to authenticated
 using (public.is_admin(organization_id))
 with check (public.is_admin(organization_id) and updated_by=(select auth.uid()));
revoke all on public.billing_seller_profiles from anon,authenticated;
grant select,insert,update on public.billing_seller_profiles to authenticated;

alter table public.billing_invoices
 add column if not exists source_type text not null default 'manual'
   check (source_type in ('manual','draft')),
 add column if not exists draft_content jsonb;
alter table public.billing_invoices
 add constraint billing_invoices_draft_content_valid check (
  (source_type='manual' and draft_content is null)
  or (source_type='draft' and jsonb_typeof(draft_content)='object')
 );
create index if not exists billing_invoices_drafts_by_org
 on public.billing_invoices(organization_id,issue_date desc) where source_type='draft';

-- Admin-only, atomic draft reference allocation. Draft numbering is
-- intentionally independent of legal invoice numbering and KSeF assignment.
create table public.billing_draft_counters (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 period_year integer not null check (period_year between 2020 and 2100),
 last_counter integer not null check (last_counter between 1 and 999999),
 primary key(organization_id,period_year)
);
alter table public.billing_draft_counters enable row level security;
revoke all on public.billing_draft_counters from anon,authenticated;

create or replace function public.create_billing_invoice_draft(
 p_organization_id uuid,p_payload jsonb
) returns table(draft_id uuid,draft_number text)
language plpgsql security definer set search_path=''
as $$
declare v_seller public.billing_seller_profiles%rowtype;
declare v_year int;v_next int;v_number text;v_id uuid;
declare v_items jsonb;v_item jsonb;v_amount numeric(14,2):=0;
declare v_qty numeric;v_unit numeric;v_net numeric;v_tax numeric;
declare v_vat text;v_date date;v_sale date;v_due date;v_buyer text;
declare v_count int:=0;v_tax_rate numeric;
declare v_snapshot jsonb;
begin
 if auth.uid() is null or not public.is_admin(p_organization_id) then
  raise exception 'NOT_AUTHORIZED' using errcode='42501';
 end if;
 select * into v_seller from public.billing_seller_profiles
  where organization_id=p_organization_id;
 if not found then raise exception 'SELLER_PROFILE_REQUIRED';end if;
 if jsonb_typeof(p_payload) is distinct from 'object' then
  raise exception 'INVALID_DRAFT';end if;
 v_buyer:=btrim(p_payload->>'buyer_name');
 if length(v_buyer) not between 2 and 200 then raise exception 'BUYER_REQUIRED';end if;
 if length(btrim(coalesce(p_payload->>'buyer_address',''))) not between 5 and 500 then
  raise exception 'BUYER_ADDRESS_REQUIRED';end if;
 if length(coalesce(p_payload->>'buyer_nip',''))>0 and
    (p_payload->>'buyer_nip') !~ '^[0-9]{10}$' then
  raise exception 'BUYER_NIP_INVALID';end if;
 if length(coalesce(p_payload->>'notes',''))>1500 then raise exception 'NOTES_TOO_LONG';end if;
 if length(coalesce(p_payload->>'payment_method',''))>50 then raise exception 'PAYMENT_INVALID';end if;
 begin
  v_date:=(p_payload->>'issue_date')::date;
  v_sale:=(p_payload->>'sale_date')::date;
  v_due:=nullif(p_payload->>'due_on','')::date;
 exception when others then raise exception 'DATES_INVALID';end;
 if v_date is null or v_sale is null or v_due is null then raise exception 'DATES_REQUIRED';end if;
 if extract(year from v_date) not between 2020 and 2100 then raise exception 'DATE_OUT_OF_RANGE';end if;
 v_year:=extract(year from v_date)::int;
 v_items:=p_payload->'items';
 if jsonb_typeof(v_items) is distinct from 'array' or jsonb_array_length(v_items) not between 1 and 30 then
  raise exception 'ITEMS_REQUIRED';end if;
 for v_item in select value from jsonb_array_elements(v_items) loop
  v_count:=v_count+1;
  if length(btrim(coalesce(v_item->>'description',''))) not between 2 and 250 then
    raise exception 'INVALID_ITEM_DESCRIPTION';
  end if;
  v_vat:=v_item->>'vat';
  if v_vat is null or v_vat not in ('23','8','5','0','zw') then raise exception 'INVALID_VAT_RATE';end if;
  if v_vat in ('0','zw') and length(btrim(coalesce(v_item->>'vat_basis','')))<5 then
    raise exception 'VAT_BASIS_REQUIRED';end if;
  begin
   v_qty:=(v_item->>'quantity')::numeric;
   v_unit:=(v_item->>'unit_net')::numeric;
  exception when others then raise exception 'INVALID_ITEM_NUMBERS';end;
  if v_qty is null or v_qty<=0 or v_qty>100000 or
    v_qty<>round(v_qty,3) or v_unit is null or v_unit<0 or v_unit>10000000 or
    v_unit<>round(v_unit,2) then raise exception 'INVALID_ITEM_NUMBERS';end if;
  v_net:=round(v_qty*v_unit,2);
  v_tax_rate:=case v_vat when '23' then 23 when '8' then 8 when '5' then 5 else 0 end;
  v_tax:=round(v_net*v_tax_rate/100,2);
  v_amount:=v_amount+v_net+v_tax;
 end loop;
 if v_amount<=0 or v_amount>999999999 then raise exception 'INVALID_TOTAL';end if;
 insert into public.billing_draft_counters(organization_id,period_year,last_counter)
  values(p_organization_id,v_year,1)
  on conflict (organization_id,period_year)
  do update set last_counter=public.billing_draft_counters.last_counter+1
  returning last_counter into v_next;
 if v_next>999999 then raise exception 'DRAFT_NUMBER_LIMIT';end if;
 v_number:='PROJ/'||v_year||'/'||lpad(v_next::text,5,'0');
 v_snapshot:=p_payload || jsonb_build_object(
   'seller',jsonb_build_object(
     'legal_name',v_seller.legal_name,'address',v_seller.address,
     'nip',v_seller.nip,'bank_account',v_seller.bank_account
   ),'version',1,'document_status','draft_not_issued',
   'gross_amount',v_amount);
 insert into public.billing_invoices(
   organization_id,invoice_number,customer_name,issue_date,due_on,
   currency,gross_amount,amount_paid,notes,created_by,source_type,draft_content
 ) values(
   p_organization_id,v_number,v_buyer,v_date,v_due,'PLN',v_amount,0,
   left(coalesce(p_payload->>'notes',''),1500),auth.uid(),'draft',v_snapshot
 ) returning id into v_id;
 return query select v_id,v_number;
end $$;
revoke all on function public.create_billing_invoice_draft(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.create_billing_invoice_draft(uuid,jsonb) to authenticated;

comment on table public.billing_seller_profiles is 'Manager-only seller identity for draft invoice previews. KSeF not integrated.';
comment on column public.billing_invoices.source_type is 'manual = external issued invoice register; draft = proposal, not issued and not part of receivables.';
comment on function public.create_billing_invoice_draft(uuid,jsonb) is 'Creates an admin-only draft reference PROJ/YYYY/NNNNN; not a legal VAT issue number and not transmitted to KSeF.';
