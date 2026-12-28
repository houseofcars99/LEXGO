create extension if not exists pg_cron with schema pg_catalog;
create table if not exists app_private.lexgo_eli_sync_history(
 publisher text not null check(publisher in ('DU','MP')),
 year integer not null check(year between 1918 and 2100),
 last_success_at timestamptz not null default now(),
 items_synced integer not null default 0,
 primary key(publisher,year)
);
revoke all on app_private.lexgo_eli_sync_history from public,anon,authenticated;
insert into app_private.lexgo_eli_sync_history(publisher,year,items_synced)
 values ('DU',2026,1777),('MP',2026,1258)
 on conflict (publisher,year) do update set
  items_synced=excluded.items_synced,last_success_at=now();
create or replace function app_private.lexgo_sync_eli_tracked(p_publisher text,p_year integer)
 returns integer language plpgsql security definer set search_path='' as $$
declare v_count integer;
begin
 v_count:=app_private.lexgo_sync_eli_year(p_publisher,p_year);
 insert into app_private.lexgo_eli_sync_history(publisher,year,items_synced,last_success_at)
 values(p_publisher,p_year,v_count,now())
 on conflict(publisher,year) do update set items_synced=excluded.items_synced,last_success_at=now();
 return v_count;
end $$;
revoke all on function app_private.lexgo_sync_eli_tracked(text,integer) from public,anon,authenticated;
grant execute on function app_private.lexgo_sync_eli_tracked(text,integer) to service_role;
