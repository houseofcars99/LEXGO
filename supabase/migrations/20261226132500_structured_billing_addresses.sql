-- Structured address and legal-entity-only KRS/REGON in CRM and draft invoices.
-- Old unstructured address fields and snapshots remain intact for historical records.
-- New values maintain the legacy composite address for older consumers.
alter table public.clients
 add column if not exists street text,
 add column if not exists postal_code text,
 add column if not exists city text;
alter table public.billing_seller_profiles
 add column if not exists seller_kind text not null default 'person',
 add column if not exists street text,
 add column if not exists postal_code text,
 add column if not exists city text;
alter table public.billing_invoices
 add column if not exists buyer_kind text not null default 'person',
 add column if not exists buyer_street text,
 add column if not exists buyer_postal_code text,
 add column if not exists buyer_city text;

-- Existing entities carrying company identifiers are company records; never clear old data.
update public.billing_seller_profiles set seller_kind='company'
 where krs is not null or regon is not null;
update public.billing_invoices set buyer_kind='company'
 where buyer_krs is not null or buyer_regon is not null
 or exists(select 1 from public.clients c where c.id=client_id and c.kind='company');
-- Legacy address fields are retained in place; no guesses about splitting historical data.

alter table public.clients add constraint clients_structured_address_and_kind check (
 (street is null or char_length(street)<=250)
 and (postal_code is null or postal_code ~ '^[0-9]{2}-[0-9]{3}$')
 and (city is null or char_length(city)<=120)
 and (kind='company' or (krs is null and regon is null))
);
alter table public.billing_seller_profiles add constraint seller_structured_address_and_kind check (
 seller_kind in ('person','company')
 and (street is null or char_length(street)<=250)
 and (postal_code is null or postal_code ~ '^[0-9]{2}-[0-9]{3}$')
 and (city is null or char_length(city)<=120)
 and (seller_kind='company' or (krs is null and regon is null))
);
alter table public.billing_invoices add constraint invoice_structured_address_and_kind check (
 buyer_kind in ('person','company')
 and (buyer_street is null or char_length(buyer_street)<=250)
 and (buyer_postal_code is null or buyer_postal_code ~ '^[0-9]{2}-[0-9]{3}$')
 and (buyer_city is null or char_length(buyer_city)<=120)
 and (buyer_kind='company' or (buyer_krs is null and buyer_regon is null))
);

-- Recompute relational columns from immutable draft snapshots and reject wrong-company links.
-- Existing audit and RLS policies are unchanged.
create or replace function public.billing_invoice_contractor_guard()
returns trigger language plpgsql set search_path=''
as $$
declare v_ref text; v_client_kind text;
begin
 if new.source_type='draft' then
   v_ref:=nullif(btrim(coalesce(new.draft_content->>'client_id','')),'');
   if v_ref is not null then
     begin new.client_id:=v_ref::uuid;
     exception when invalid_text_representation then raise exception 'INVALID_CLIENT_ID'; end;
   else new.client_id:=null; end if;
   new.buyer_address:=nullif(btrim(coalesce(new.draft_content->>'buyer_address','')),'');
   new.buyer_nip:=nullif(btrim(coalesce(new.draft_content->>'buyer_nip','')),'');
   new.buyer_krs:=nullif(btrim(coalesce(new.draft_content->>'buyer_krs','')),'');
   new.buyer_regon:=nullif(btrim(coalesce(new.draft_content->>'buyer_regon','')),'');
   new.buyer_street:=nullif(btrim(coalesce(new.draft_content->>'buyer_street','')),'');
   new.buyer_postal_code:=nullif(btrim(coalesce(new.draft_content->>'buyer_postal_code','')),'');
   new.buyer_city:=nullif(btrim(coalesce(new.draft_content->>'buyer_city','')),'');
   new.buyer_kind:=coalesce(nullif(new.draft_content->>'buyer_kind',''),
     case when new.buyer_krs is not null or new.buyer_regon is not null
       then 'company' else 'person' end);
 end if;
 if new.client_id is not null then
   select c.kind into v_client_kind from public.clients c
    where c.id=new.client_id and c.organization_id=new.organization_id;
   if v_client_kind is null then
     raise exception 'CLIENT_NOT_IN_ORGANIZATION' using errcode='23514';
   end if;
 end if;
 if new.buyer_kind not in ('person','company') or new.buyer_kind is null then
    raise exception 'BUYER_KIND_INVALID' using errcode='23514';
 end if;
 if new.buyer_kind='person' and (new.buyer_krs is not null or new.buyer_regon is not null) then
    raise exception 'REGISTRY_NUMBERS_COMPANY_ONLY' using errcode='23514';
 end if;
 return new;
end $$;

-- Snapshot on creation / update with buyer kind + split address, seller kind + split address.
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
     'kind',v_seller.seller_kind,'street',coalesce(v_seller.street,''),
     'postal_code',coalesce(v_seller.postal_code,''),'city',coalesce(v_seller.city,''),
     'nip',v_seller.nip,'krs',coalesce(v_seller.krs,''),'regon',coalesce(v_seller.regon,''),
     'bank_account',v_seller.bank_account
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
  'buyer_kind',coalesce(nullif(p_payload->>'buyer_kind',''),'person'),
  'buyer_street',coalesce(p_payload->>'buyer_street',''),
  'buyer_postal_code',coalesce(p_payload->>'buyer_postal_code',''),
  'buyer_city',coalesce(p_payload->>'buyer_city',''),
  'buyer_krs',coalesce(p_payload->>'buyer_krs',''),
  'buyer_regon',coalesce(p_payload->>'buyer_regon',''),
  'client_id',coalesce(p_payload->>'client_id',''),
  'issue_date',v_date,'sale_date',v_sale,'due_on',v_due,
  'payment_method',v_payment,'notes',v_notes,
  'items',v_normalized_items,
  'seller',jsonb_build_object('legal_name',v_seller.legal_name,
   'address',v_seller.address,'nip',v_seller.nip,
   'kind',v_seller.seller_kind,'street',coalesce(v_seller.street,''),
   'postal_code',coalesce(v_seller.postal_code,''),'city',coalesce(v_seller.city,''),
   'krs',coalesce(v_seller.krs,''),'regon',coalesce(v_seller.regon,''),
   'bank_account',v_seller.bank_account),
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

-- Catalog remains accessible to staff. Invoice financial data remains admin-only through RLS.
