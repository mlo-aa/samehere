-- Incremental on top of 0003 (already applied; 0003 is left untouched). Idempotent: safe to run more than once.
--  1. Invitations are written ONLY by the server (service_role), so the insert/update/delete policies go away.
--  2. The "approve an unconfirmed account" path is removed: approve_invite and invite_account_status are dropped.
--  3. accept_invites_for_user deletes with RETURNING (atomic: two concurrent calls cannot both accept the same invite) and
--     uses a neutral display name.
--  4. email_is_member: lets the server refuse to invite someone who already belongs, without exposing who has an account.

drop policy if exists pending_invites_admin_insert on public.pending_invites;
drop policy if exists pending_invites_admin_update on public.pending_invites;
drop policy if exists pending_invites_admin_delete on public.pending_invites;
revoke insert, update, delete, truncate on public.pending_invites from anon, authenticated;
-- pending_invites_admin_select (admins of the org read it) stays.

drop function if exists public.approve_invite(uuid, uuid);
drop function if exists public.invite_account_status(text[]);

create or replace function public.accept_invites_for_user(_user uuid) returns integer
  language plpgsql security definer set search_path = '' as $$
declare _email text; _confirmed timestamptz; _n integer := 0; _inv record;
begin
  select lower(u.email), u.email_confirmed_at into _email, _confirmed from auth.users u where u.id = _user;
  if _email is null or _confirmed is null then return 0; end if;
  -- DELETE ... RETURNING inside the loop: a row can be taken by only one caller, so the membership, the event and the
  -- counter are produced exactly once even if two requests arrive together.
  for _inv in
    with taken as (delete from public.pending_invites where email = _email returning *)
    select * from taken order by created_at
  loop
    insert into public.members (org_id, user_id, display_name, role)
    values (_inv.org_id, _user, 'Member', _inv.role)
    on conflict (org_id, user_id) do nothing;          -- already a member: keep the existing role, never escalate
    insert into public.events (org_id, actor, type, payload)
    values (_inv.org_id, _user::text, 'invite.accepted', jsonb_build_object('role', _inv.role));
    _n := _n + 1;
  end loop;
  return _n;
end $$;

create or replace function public.email_is_member(_org uuid, _email text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.members m join auth.users u on u.id = m.user_id
    where m.org_id = _org and lower(u.email) = lower(btrim(_email))
  )
$$;

revoke all on function public.accept_invites_for_user(uuid), public.email_is_member(uuid, text) from public, anon, authenticated;
grant execute on function public.accept_invites_for_user(uuid), public.email_is_member(uuid, text) to service_role;
