create or replace function app_private.lexgo_sync_eli_year(p_publisher text,p_year integer)
returns integer language plpgsql security definer set search_path='' as $$
declare v_result extensions.http_response;v_payload jsonb;v_rows integer;
begin
 if p_publisher not in ('DU','MP') or p_year<1918 or p_year>extract(year from now())::integer then
  raise exception 'INVALID_ELI_YEAR';
 end if;
 select * into v_result from extensions.http_get(
   'https://api.sejm.gov.pl/eli/acts/'||p_publisher||'/'||p_year
 );
 if v_result.status<>200 then raise exception 'ELI_HTTP_%',v_result.status; end if;
 v_payload:=v_result.content::jsonb;
 if jsonb_typeof(v_payload->'items')<>'array' then raise exception 'ELI_BAD_RESPONSE'; end if;
 insert into public.legal_source_index(id,source,title,identifier,public_url,published_date,metadata,last_checked_at)
 select
   'ELI:'||coalesce(nullif(x->>'ELI',''),p_publisher||'/'||p_year||'/'||(x->>'pos')),
   'ELI',
   left(x->>'title',600),
   left(coalesce(x->>'displayAddress',''),150),
   'https://eli.gov.pl/eli/'||
      coalesce(nullif(x->>'ELI',''),p_publisher||'/'||p_year||'/'||(x->>'pos'))||'/ogl',
   case when (x->>'promulgation')~'^\d{4}-\d{2}-\d{2}$' then (x->>'promulgation')::date else null end,
   jsonb_build_object('status',x->>'status','type',x->>'type',
     'changeDate',x->>'changeDate','textPDF',x->'textPDF','textHTML',x->'textHTML',
     'year',p_year,'publisher',p_publisher,'pos',x->>'pos',
     'volume',x->>'volume','address',x->>'address',
     'source','https://api.sejm.gov.pl/eli/acts'),
   now()
 from jsonb_array_elements(v_payload->'items') x
 where x->>'title' is not null
   and (x->>'pos') ~ '^\d{1,6}$'
   and coalesce(nullif(x->>'ELI',''),p_publisher||'/'||p_year||'/'||(x->>'pos'))
       ~ '^(DU|MP)/\d{4}/\d{1,9}$'
 on conflict(id) do update set
   title=excluded.title,
   identifier=excluded.identifier,
   public_url=excluded.public_url,
   published_date=excluded.published_date,
   metadata=excluded.metadata,
   last_checked_at=excluded.last_checked_at;
 get diagnostics v_rows=row_count;
 return v_rows;
end $$;
revoke all on function app_private.lexgo_sync_eli_year(text,integer) from public,anon,authenticated;
grant execute on function app_private.lexgo_sync_eli_year(text,integer) to service_role;
comment on function app_private.lexgo_sync_eli_year(text,integer) is
 'Uses canonical official ELI identifiers including historical Monitor Polski duplicate publication positions.';
