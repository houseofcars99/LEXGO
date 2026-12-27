-- Operator-only settlement of an AI call with unknown provider outcome.
-- Use after reconciling usage with the provider billing ledger.
create or replace function public.ai_budget_reconcile_uncertain(
 p_reservation uuid,p_actual_micro_usd bigint
) returns boolean language plpgsql security definer set search_path='' as $$
declare r public.ai_budget_reservations%rowtype; charged bigint;
begin
 if p_actual_micro_usd is null or p_actual_micro_usd<0 then
   raise exception 'INVALID_RECONCILIATION_AMOUNT';
 end if;
 select * into r from public.ai_budget_reservations where id=p_reservation for update;
 if not found or r.state<>'uncertain' then return false; end if;
 charged:=least(p_actual_micro_usd,r.reserved_micro_usd);
 update public.ai_budget_reservations
 set state='captured',captured_micro_usd=charged,
     overrun_micro_usd=greatest(0,p_actual_micro_usd-r.reserved_micro_usd),
     settled_at=now()
 where id=p_reservation;
 update public.ai_budget_wallets
 set available_micro_usd=available_micro_usd+(r.reserved_micro_usd-charged),
     updated_at=now()
 where organization_id=r.organization_id;
 return true;
end $$;
revoke all on function public.ai_budget_reconcile_uncertain(uuid,bigint)
 from public,anon,authenticated;
grant execute on function public.ai_budget_reconcile_uncertain(uuid,bigint) to service_role;
