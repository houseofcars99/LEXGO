-- Clarify invitation acceptance failures without revealing target email.
-- Valid invitation links remain bound to the exact confirmed recipient address.
create or replace function public.accept_team_invitation(p_token text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_org uuid; v_id uuid; v_name text; v_pos text; v_email text;
declare v_target_email text; v_is_confirmed boolean;
begin
 if auth.uid() is null or p_token is null or length(p_token)<>64
   or p_token !~ '^[a-f0-9]{64}$' then
  raise exception 'INVALID_INVITATION';
 end if;
 select lower(email), email_confirmed_at is not null
   into v_email,v_is_confirmed
 from auth.users where id=auth.uid();
 if coalesce(v_is_confirmed,false)=false then
  raise exception 'CONFIRM_EMAIL_FIRST';
 end if;
 select i.id,i.organization_id,i.display_name,i.position,lower(i.email)
   into v_id,v_org,v_name,v_pos,v_target_email
 from public.team_invitations i
 where i.token_digest=encode(extensions.digest(p_token,'sha256'),'hex')
  and i.revoked_at is null and i.accepted_at is null
  and i.expires_at>now()
 for update;
 if v_id is null then
  raise exception 'INVITATION_NOT_FOUND_OR_EXPIRED';
 end if;
 if v_target_email is distinct from v_email then
  -- The invitation exists, but this session belongs to a different person.
  raise exception 'INVITATION_OTHER_EMAIL';
 end if;
 if exists(select 1 from public.memberships
     where organization_id=v_org and user_id=auth.uid()) then
  raise exception 'ALREADY_MEMBER';
 end if;
 insert into public.memberships(organization_id,user_id,role)
 values(v_org,auth.uid(),'member');
 insert into public.team_profiles(organization_id,user_id,display_name,position)
 values(v_org,auth.uid(),v_name,v_pos);
 update public.team_invitations
  set accepted_by=auth.uid(),accepted_at=now() where id=v_id;
 return v_org;
end $$;

revoke all on function public.accept_team_invitation(text) from public,anon,authenticated;
grant execute on function public.accept_team_invitation(text) to authenticated;
comment on function public.accept_team_invitation(text) is
 'Consumes seven-day email-bound team invitation. Wrong logged-in account returns INVITATION_OTHER_EMAIL; no target email is exposed.';
