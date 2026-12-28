create or replace function app_private.lexgo_sync_eli_backfill_step(p_per_publisher integer default 2)
returns table(publisher text,year integer,synced integer)
language plpgsql security definer set search_path='' as $$
declare v_pub text;v_response extensions.http_response;v_year integer;v_count integer;v_done integer;
begin
 if p_per_publisher not between 1 and 5 then raise exception 'INVALID_ELI_BATCH'; end if;
 foreach v_pub in array array['DU','MP'] loop
  select * into v_response
    from extensions.http_get('https://api.sejm.gov.pl/eli/acts/'||v_pub);
  if v_response.status<>200 then raise exception 'ELI_CATALOG_HTTP_%',v_response.status; end if;
  v_done:=0;
  for v_year in
    select (x.value)::integer
    from jsonb_array_elements_text((v_response.content::jsonb)->'years') x(value)
    where (x.value)::integer <= extract(year from now())::integer
      and not exists(select 1 from app_private.lexgo_eli_sync_history h
        where h.publisher=v_pub and h.year=(x.value)::integer)
    order by (x.value)::integer desc
    limit p_per_publisher
  loop
   v_count:=app_private.lexgo_sync_eli_tracked(v_pub,v_year);
   publisher:=v_pub;year:=v_year;synced:=v_count;
   return next;
   v_done:=v_done+1;
  end loop;
 end loop;
end $$;
revoke all on function app_private.lexgo_sync_eli_backfill_step(integer) from public,anon,authenticated;
grant execute on function app_private.lexgo_sync_eli_backfill_step(integer) to service_role;
select cron.schedule(
 'lexgo-eli-current',
 '12 2 * * *',
 $job$select app_private.lexgo_sync_eli_tracked('DU',extract(year from now())::integer);
 select app_private.lexgo_sync_eli_tracked('MP',extract(year from now())::integer);$job$
);
select cron.schedule(
 'lexgo-eli-history',
 '45 2 * * *',
 $job$select * from app_private.lexgo_sync_eli_backfill_step(3);$job$
);
