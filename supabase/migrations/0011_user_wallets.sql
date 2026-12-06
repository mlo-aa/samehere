-- Wallets with Cavos. One wallet per PERSON (the Cavos account is derived from the Supabase user id), not per organization.
-- Idempotent: safe to run more than once. NOT applied by the pull request: the owner applies it.
--
--  1. user_wallets: the Stellar (G...) address of a person's Cavos wallet. The owner can read their own row; nobody writes from the client.
--     The server writes it after it checked a signed message AND that the signing key is a signer of that account on Stellar.
--  2. link_user_wallet(): service-only. Stores the wallet and copies it (verified) to the person's member rows that have none yet.
--  3. wallet_for_email(): service-only. The verified wallet of a confirmed email, so an admin can add an invited person to the shared account.
--  4. activate_invited_admin(): same as 0005 but the event no longer says "pollar".

create table if not exists public.user_wallets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  wallet text not null unique check (wallet ~ '^G[A-Z2-7]{55}$'),
  control_key text not null check (control_key ~ '^G[A-Z2-7]{55}$'),   -- the key that signed the proof (a signer of `wallet`)
  verified_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.user_wallets enable row level security;
revoke all on public.user_wallets from anon;
revoke insert, update, delete, truncate on public.user_wallets from authenticated;
drop policy if exists user_wallets_owner_select on public.user_wallets;
create policy user_wallets_owner_select on public.user_wallets for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.link_user_wallet(_user uuid, _wallet text, _control text)
  returns void language plpgsql security definer set search_path = '' as $$
declare _current text;
begin
  if _user is null or coalesce(_wallet, '') = '' then raise exception 'user and wallet are required'; end if;
  select w.wallet into _current from public.user_wallets w where w.user_id = _user;
  if _current is not null and _current <> _wallet then
    -- A Cavos wallet is a pure function of the person and the app: a different address means something is wrong. Never overwrite.
    raise exception 'wallet_conflict' using errcode = 'P0001';
  end if;
  insert into public.user_wallets (user_id, wallet, control_key) values (_user, _wallet, _control)
  on conflict (user_id) do update set control_key = excluded.control_key, verified_at = now();
  update public.members m set wallet = _wallet, wallet_verified_at = now() where m.user_id = _user and m.wallet is null;
  update public.members m set wallet_verified_at = now() where m.user_id = _user and m.wallet = _wallet;
end $$;
revoke all on function public.link_user_wallet(uuid, text, text) from public, anon, authenticated;
grant execute on function public.link_user_wallet(uuid, text, text) to service_role;

create or replace function public.wallet_for_email(_email text)
  returns text language sql stable security definer set search_path = '' as $$
  select w.wallet from public.user_wallets w join auth.users u on u.id = w.user_id
   where lower(u.email) = lower(btrim(_email)) and u.email_confirmed_at is not null limit 1
$$;
revoke all on function public.wallet_for_email(text) from public, anon, authenticated;
grant execute on function public.wallet_for_email(text) to service_role;

create or replace function public.activate_invited_admin(_user uuid, _org uuid, _wallet text, _display_name text)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare _email text; _id uuid;
begin
  select lower(u.email) into _email from auth.users u where u.id = _user and u.email_confirmed_at is not null;
  if _email is null then raise exception 'confirmed email required' using errcode = '28000'; end if;
  if not exists (select 1 from public.admin_invites i where i.org_id = _org and i.email = _email) then
    raise exception 'no admin invitation for this email' using errcode = 'P0002';
  end if;
  update public.members m set role = 'admin', wallet = _wallet, wallet_verified_at = now(), display_name = _display_name
   where m.org_id = _org and m.user_id = _user returning m.id into _id;
  if _id is null then
    insert into public.members (org_id, user_id, display_name, role, wallet, wallet_verified_at)
    values (_org, _user, _display_name, 'admin', _wallet, now()) returning id into _id;
  end if;
  update public.admin_invites set wallet = _wallet, added_on_chain_at = coalesce(added_on_chain_at, now()) where org_id = _org and email = _email;
  insert into public.events (org_id, actor, type, payload)
  values (_org, _user::text, 'admin.activated', jsonb_build_object('wallet', _wallet, 'method', 'cavos-wallet'));
  return _id;
end $$;
revoke all on function public.activate_invited_admin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.activate_invited_admin(uuid, uuid, text, text) to service_role;
