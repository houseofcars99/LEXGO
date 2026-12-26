-- Net-first, VAT-aware manual billing entries. Existing gross-only entries are preserved.
-- Projects remain unchanged; all admin-only billing policies and audit triggers remain in place.
alter table public.billing_invoices
 add column if not exists net_amount numeric(14,2),
 add column if not exists vat_rate text,
 add column if not exists vat_amount numeric(14,2);

alter table public.billing_invoices
 add constraint billing_manual_net_vat_valid check (
  (source_type='draft' and net_amount is null and vat_rate is null and vat_amount is null)
  or
  (source_type='manual' and (
    (net_amount is null and vat_rate is null and vat_amount is null)
    or
    (net_amount>0 and net_amount<=999999999
      and vat_rate in ('23','8','5','0','zw')
      and vat_amount is not null and vat_amount>=0
      and gross_amount=net_amount+vat_amount
      and vat_amount=round(net_amount*
         case vat_rate
           when '23' then 23
           when '8' then 8
           when '5' then 5
           else 0
         end / 100,2)
    )
  ))
 );

create or replace function public.billing_invoice_calculate_net_vat()
returns trigger language plpgsql set search_path=''
as $$
declare v_rate numeric;
begin
 if new.source_type='draft' then
  if new.net_amount is not null or new.vat_rate is not null
     or new.vat_amount is not null then
   raise exception 'DRAFT_NET_VAT_NOT_APPLICABLE';
  end if;
  return new;
 end if;

 -- Preserve original gross-only data without inventing a historical VAT rate.
 if new.net_amount is null and new.vat_rate is null then
  if new.vat_amount is not null then raise exception 'NET_VAT_BOTH_REQUIRED';end if;
  return new;
 end if;

 if new.net_amount is null or new.vat_rate is null then
  raise exception 'NET_VAT_BOTH_REQUIRED';
 end if;
 if new.net_amount<=0 or new.net_amount>999999999 then
  raise exception 'NET_AMOUNT_INVALID';
 end if;
 if new.vat_rate not in ('23','8','5','0','zw') then
  raise exception 'VAT_RATE_INVALID';
 end if;
 v_rate:=case new.vat_rate
  when '23' then 23
  when '8' then 8
  when '5' then 5
  else 0
 end;
 new.vat_amount:=round(new.net_amount*v_rate/100,2);
 new.gross_amount:=new.net_amount+new.vat_amount;
 if new.gross_amount>999999999 then
  raise exception 'GROSS_AMOUNT_INVALID';
 end if;
 if new.amount_paid<0 or new.amount_paid>new.gross_amount then
  raise exception 'PAID_AMOUNT_EXCEEDS_GROSS';
 end if;
 return new;
end $$;

create trigger billing_invoice_net_vat
 before insert or update on public.billing_invoices
 for each row execute function public.billing_invoice_calculate_net_vat();

comment on column public.billing_invoices.net_amount is
 'Entered net amount on manual ledger entries; null for historical gross-only records and draft projects.';
comment on column public.billing_invoices.vat_rate is
 'Chosen VAT rate: 23, 8, 5, 0, zw. No automatic decision about VAT eligibility.';
comment on column public.billing_invoices.vat_amount is
 'VAT amount computed in PostgreSQL for manual ledger entries; null on older gross-only entries.';
