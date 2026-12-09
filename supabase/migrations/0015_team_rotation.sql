-- Team rotation (treasury contract v2). The chain decides who the admins are; this keeps our copy of the roles in step with it.
--   * admin_invites.replaces_wallet: the invitation is for the person who takes over the seat of that admin (so it does not need a free seat).
--   * sync_team_roles(): server only. Admins whose wallet is no longer on the shared account become readers (they keep read access and
--     their history); people with a verified wallet that now IS on the shared account become admins. Never runs with an empty list.
alter table public.admin_invites add column if not exists replaces_wallet text check (replaces_wallet is null or replaces_wallet ~ '^G[A-Z2-7]{55}$');

create or replace function public.sync_team_roles(_org uuid, _wallets text[]) returns integer
  language plpgsql security definer set search_path = '' as $$
declare _demoted int := 0; _promoted int := 0;
begin
  if _wallets is null or coalesce(array_length(_wallets, 1), 0) = 0 then return 0; end if;
  with d as (
    update public.members m set role = 'lector'
     where m.org_id = _org and m.role = 'admin' and not (m.wallet = any(_wallets))
    returning m.user_id, m.wallet
  ), l as (
    insert into public.events (org_id, actor, type, payload)
    select _org, coalesce(d.user_id::text, 'chain'), 'admin.removed', jsonb_build_object('wallet', d.wallet) from d returning 1
  ) select count(*) into _demoted from l;
  with p as (
    update public.members m set role = 'admin', wallet = w.wallet, wallet_verified_at = now()
      from public.user_wallets w
     where m.org_id = _org and m.user_id = w.user_id and m.role <> 'admin' and w.wallet = any(_wallets)
    returning m.user_id, w.wallet
  ), l as (
    insert into public.events (org_id, actor, type, payload)
    select _org, p.user_id::text, 'admin.activated', jsonb_build_object('wallet', p.wallet, 'method', 'team-rotation') from p returning 1
  ) select count(*) into _promoted from l;
  return _demoted + _promoted;
end $$;
revoke all on function public.sync_team_roles(uuid, text[]) from public, anon, authenticated;
grant execute on function public.sync_team_roles(uuid, text[]) to service_role;
