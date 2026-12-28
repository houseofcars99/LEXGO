create or replace function app_private.lexgo_eli_maintenance(p_per_publisher integer default 3)
 returns table(publisher text,year integer,synced integer)
 language plpgsql security definer set search_path='' as $$
declare v_pub text;v_year integer;v_rows integer;
begin
 if p_per_publisher not between 1 and 5 then raise exception 'INVALID_ELI_BATCH'; end if;
 -- New years are ingested before cycling older years.
 if exists (
  select 1 from (
    select 'DU' as publisher,jsonb_array_elements_text(((extensions.http_get('https://api.sejm.gov.pl/eli/acts/DU')).content::jsonb)->'years')::int as year
    union all
    select 'MP' as publisher,jsonb_array_elements_text(((extensions.http_get('https://api.sejm.gov.pl/eli/acts/MP')).content::jsonb)->'years')::int as year
  ) years
  where not exists (select 1 from app_private.lexgo_eli_sync_history h where h.publisher=years.publisher and h.year=years.year)
 ) then
  return query select * from app_private.lexgo_sync_eli_backfill_step(p_per_publisher);
  return;
 end if;
 foreach v_pub in array array['DU','MP'] loop
  for v_year in
    select h.year from app_private.lexgo_eli_sync_history h
    where h.publisher=v_pub and h.year<extract(year from now())::integer
    order by h.last_success_at asc,h.year desc limit p_per_publisher
  loop
   v_rows:=app_private.lexgo_sync_eli_tracked(v_pub,v_year);
   publisher:=v_pub;year:=v_year;synced:=v_rows;return next;
  end loop;
 end loop;
end $$;
revoke all on function app_private.lexgo_eli_maintenance(integer) from public,anon,authenticated;
grant execute on function app_private.lexgo_eli_maintenance(integer) to service_role;
select cron.unschedule('lexgo-eli-history');
select cron.schedule('lexgo-eli-maintenance','45 2 * * *',
 $job$select * from app_private.lexgo_eli_maintenance(3);$job$);
