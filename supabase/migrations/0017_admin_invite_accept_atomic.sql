-- Accepting an admin invitation was left half done: once the wallet was added on chain, `added_on_chain_at` was stamped but
-- `accepted_at/accepted_by` stayed NULL and no `members` row was created, so the person was an admin on chain but could not see the organization,
-- and the "you were invited to be an admin" banner never went away. Idempotent: safe to run more than once. NOT applied by the pull request.
--
--  1. activate_invited_admin(): same as 0011 but it also stamps accepted_by/accepted_at, only writes the event when something changed
--     (so running it twice does not log twice), and the event no longer says "cavos-wallet".
--  2. reconcile_admin_invites(user): service only. Completes, for that person, every invitation whose wallet is on chain
--     (added_on_chain_at) and that has no members row yet. Never touches an organization where the person already has a row (a replaced
--     admin is a reader there and stays one).
--  3. reconcile_org_admin_invites(org), seat_admin_invites(org, wallets): service only. The team sync marks the invitations whose wallet is now a
--     member of the shared account AND completes them in the same call (one transaction).
--  4. pending_admin_invite_orgs() / has_pending_admin_invite(): an invitation is pending only while it is not accepted, not expired, its
--     organization exists and the person has no members row there.

create or replace function public.activate_invited_admin(_user uuid, _org uuid, _wallet text, _display_name text)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare _email text; _id uuid; _role text; _w text; _changed boolean := false;
begin
  select lower(u.email) into _email from auth.users u where u.id = _user and u.email_confirmed_at is not null;
  if _email is null then raise exception 'confirmed email required' using errcode = '28000'; end if;
  if not exists (select 1 from public.admin_invites i where i.org_id = _org and i.email = _email) then
    raise exception 'no admin invitation for this email' using errcode = 'P0002';
  end if;
  select m.id, m.role, m.wallet into _id, _role, _w from public.members m where m.org_id = _org and m.user_id = _user;
  if _id is null then
    insert into public.members (org_id, user_id, display_name, role, wallet, wallet_verified_at)
    values (_org, _user, _display_name, 'admin', _wallet, now()) returning id into _id;
    _changed := true;
  elsif _role <> 'admin' or _w is distinct from _wallet then
    update public.members set role = 'admin', wallet = _wallet, wallet_verified_at = now(), display_name = _display_name where id = _id;
    _changed := true;
  end if;
  update public.admin_invites
     set wallet = _wallet, added_on_chain_at = coalesce(added_on_chain_at, now()),
         accepted_by = coalesce(accepted_by, _user), accepted_at = coalesce(accepted_at, now())
   where org_id = _org and email = _email;
  if _changed then
    insert into public.events (org_id, actor, type, payload) values (_org, _user::text, 'admin.activated', jsonb_build_object('wallet', _wallet, 'method', 'wallet'));
  end if;
  return _id;
end $$;
revoke all on function public.activate_invited_admin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.activate_invited_admin(uuid, uuid, text, text) to service_role;

create or replace function public.reconcile_admin_invites(_user uuid) returns integer
  language plpgsql security definer set search_path = '' as $$
declare _email text; _wallet text; r record; _n integer := 0;
begin
  select lower(u.email) into _email from auth.users u where u.id = _user and u.email_confirmed_at is not null;
  select w.wallet into _wallet from public.user_wallets w where w.user_id = _user;
  if _email is null or _wallet is null then return 0; end if;
  for r in
    select i.org_id from public.admin_invites i join public.organizations o on o.id = i.org_id
     where i.email = _email and i.added_on_chain_at is not null and i.wallet = _wallet
       and not exists (select 1 from public.members m where m.org_id = i.org_id and m.user_id = _user)
  loop
    perform public.activate_invited_admin(_user, r.org_id, _wallet, left(split_part(_email, '@', 1), 80));
    _n := _n + 1;
  end loop;
  return _n;
end $$;
revoke all on function public.reconcile_admin_invites(uuid) from public, anon, authenticated;
grant execute on function public.reconcile_admin_invites(uuid) to service_role;

create or replace function public.reconcile_org_admin_invites(_org uuid) returns integer
  language plpgsql security definer set search_path = '' as $$
declare r record; _n integer := 0;
begin
  for r in
    select u.id as user_id, lower(u.email) as email, i.wallet
      from public.admin_invites i
      join auth.users u on lower(u.email) = i.email and u.email_confirmed_at is not null
      join public.user_wallets w on w.user_id = u.id and w.wallet = i.wallet
     where i.org_id = _org and i.added_on_chain_at is not null
       and not exists (select 1 from public.members m where m.org_id = _org and m.user_id = u.id)
  loop
    perform public.activate_invited_admin(r.user_id, _org, r.wallet, left(split_part(r.email, '@', 1), 80));
    _n := _n + 1;
  end loop;
  return _n;
end $$;
revoke all on function public.reconcile_org_admin_invites(uuid) from public, anon, authenticated;
grant execute on function public.reconcile_org_admin_invites(uuid) to service_role;

create or replace function public.seat_admin_invites(_org uuid, _wallets text[]) returns integer
  language plpgsql security definer set search_path = '' as $$
begin
  if _wallets is null or coalesce(array_length(_wallets, 1), 0) = 0 then return 0; end if;
  update public.admin_invites set added_on_chain_at = now()
   where org_id = _org and added_on_chain_at is null and wallet = any(_wallets);
  return public.reconcile_org_admin_invites(_org);
end $$;
revoke all on function public.seat_admin_invites(uuid, text[]) from public, anon, authenticated;
grant execute on function public.seat_admin_invites(uuid, text[]) to service_role;

create or replace function public.pending_admin_invite_orgs() returns setof uuid
  language sql stable security definer set search_path = '' as $$
  select i.org_id from public.admin_invites i join public.organizations o on o.id = i.org_id
   where i.email = lower(coalesce(auth.jwt() ->> 'email', ''))
     and i.accepted_at is null and i.expires_at > now()
     and not exists (select 1 from public.members m where m.org_id = i.org_id and m.user_id = auth.uid())
   order by i.created_at desc
$$;
revoke all on function public.pending_admin_invite_orgs() from public, anon;
grant execute on function public.pending_admin_invite_orgs() to authenticated;

create or replace function public.has_pending_admin_invite() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pending_admin_invite_orgs())
$$;
revoke all on function public.has_pending_admin_invite() from public, anon;
grant execute on function public.has_pending_admin_invite() to authenticated;
