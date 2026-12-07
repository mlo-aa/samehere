-- Wallets with a PASSKEY of their own (a Stellar smart wallet, C...). Replaces the Cavos wallets of 0011. Idempotent. NOT applied by the pull request:
-- the owner applies it, then runs the clean reset (old Cavos/Pollar organizations are not migrated).
--
--  1. user_wallets: one wallet per PERSON. It now holds the C... address and what the app needs to open it on ANY device without asking an indexer:
--     the credential id and public key of the passkey that created it, and the creation transaction. `verified_at` is null until the person proves
--     they hold the passkey (a WebAuthn assertion over a one-time server challenge); only a verified wallet counts anywhere else.
--  2. wallet_signers: extra passkeys added as signers of the wallet (Settings -> "add another passkey").
--  3. wallet_challenges: one-time challenges. `consume_wallet_challenge` is atomic: of N concurrent uses of a challenge exactly one wins.
--  4. link_user_wallet / save_user_wallet: service-only. 5. activate_invited_admin: the event says "passkey-wallet".

alter table public.user_wallets drop column if exists control_key;
alter table public.user_wallets drop constraint if exists user_wallets_wallet_check;
alter table public.user_wallets add constraint user_wallets_wallet_check check (wallet ~ '^[GC][A-Z2-7]{55}$');
alter table public.user_wallets add column if not exists credential_id text;
alter table public.user_wallets add column if not exists public_key text check (public_key is null or public_key ~ '^04[0-9a-f]{128}$');
alter table public.user_wallets add column if not exists creation_tx text;
alter table public.user_wallets add column if not exists creation_ledger bigint;
alter table public.user_wallets add column if not exists birth_wasm_hash text;
alter table public.user_wallets alter column verified_at drop not null;
alter table public.user_wallets alter column verified_at drop default;

create table if not exists public.wallet_signers (
  credential_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet text not null,
  public_key text not null check (public_key ~ '^04[0-9a-f]{128}$'),
  label text,
  created_at timestamptz not null default now()
);
alter table public.wallet_signers enable row level security;
revoke all on public.wallet_signers from anon;
revoke insert, update, delete, truncate on public.wallet_signers from authenticated;
drop policy if exists wallet_signers_owner_select on public.wallet_signers;
create policy wallet_signers_owner_select on public.wallet_signers for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.wallet_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('link-wallet')),
  challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table public.wallet_challenges enable row level security;
revoke all on public.wallet_challenges from anon, authenticated;
grant select, insert, update, delete on public.wallet_challenges to service_role;

create or replace function public.consume_wallet_challenge(_user uuid, _purpose text, _challenge text)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare _n integer;
begin
  delete from public.wallet_challenges where expires_at < now() - interval '1 hour';
  update public.wallet_challenges set used_at = now()
   where user_id = _user and purpose = _purpose and challenge = _challenge and used_at is null and expires_at > now();
  get diagnostics _n = row_count;
  return _n = 1;
end $$;
revoke all on function public.consume_wallet_challenge(uuid, text, text) from public, anon, authenticated;
grant execute on function public.consume_wallet_challenge(uuid, text, text) to service_role;

-- Saves the wallet the server just deployed for this person (NOT yet verified). A different address for the same person is never overwritten.
create or replace function public.save_user_wallet(_user uuid, _wallet text, _credential text, _public_key text, _tx text, _ledger bigint, _wasm text)
  returns void language plpgsql security definer set search_path = '' as $$
declare _current text;
begin
  if _user is null or coalesce(_wallet, '') = '' then raise exception 'user and wallet are required'; end if;
  select w.wallet into _current from public.user_wallets w where w.user_id = _user;
  if _current is not null and _current <> _wallet then raise exception 'wallet_conflict' using errcode = 'P0001'; end if;
  insert into public.user_wallets (user_id, wallet, credential_id, public_key, creation_tx, creation_ledger, birth_wasm_hash)
  values (_user, _wallet, _credential, _public_key, _tx, _ledger, _wasm)
  on conflict (user_id) do nothing;
end $$;
revoke all on function public.save_user_wallet(uuid, text, text, text, text, bigint, text) from public, anon, authenticated;
grant execute on function public.save_user_wallet(uuid, text, text, text, text, bigint, text) to service_role;

-- The person proved they hold the passkey: the wallet is verified, and copied to their member rows that have none yet.
drop function if exists public.link_user_wallet(uuid, text, text);
create or replace function public.link_user_wallet(_user uuid, _wallet text)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.user_wallets set verified_at = coalesce(verified_at, now()) where user_id = _user and wallet = _wallet;
  if not found then raise exception 'wallet_unknown' using errcode = 'P0001'; end if;
  update public.members m set wallet = _wallet, wallet_verified_at = now() where m.user_id = _user and m.wallet is null;
  update public.members m set wallet_verified_at = now() where m.user_id = _user and m.wallet = _wallet;
end $$;
revoke all on function public.link_user_wallet(uuid, text) from public, anon, authenticated;
grant execute on function public.link_user_wallet(uuid, text) to service_role;

create or replace function public.wallet_for_email(_email text)
  returns text language sql stable security definer set search_path = '' as $$
  select w.wallet from public.user_wallets w join auth.users u on u.id = w.user_id
   where lower(u.email) = lower(btrim(_email)) and u.email_confirmed_at is not null and w.verified_at is not null limit 1
$$;
revoke all on function public.wallet_for_email(text) from public, anon, authenticated;
grant execute on function public.wallet_for_email(text) to service_role;

alter table public.admin_invites drop constraint if exists admin_invites_replaces_wallet_check;
alter table public.admin_invites add constraint admin_invites_replaces_wallet_check check (replaces_wallet is null or replaces_wallet ~ '^[GC][A-Z2-7]{55}$');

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
  values (_org, _user::text, 'admin.activated', jsonb_build_object('wallet', _wallet, 'method', 'passkey-wallet'));
  return _id;
end $$;
revoke all on function public.activate_invited_admin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.activate_invited_admin(uuid, uuid, text, text) to service_role;
