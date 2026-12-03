-- Passkeys (WebAuthn) as an optional way to sign in, next to the password and the magic link. Idempotent: safe to run more than once.
-- NOT applied by the pull request: the owner applies it.
--
--  1. user_passkeys: one row per registered credential. The owner can read and delete their own rows; nobody can insert or update
--     from the client (the server verifies the ceremony and writes with the service role, including the signature counter).
--  2. webauthn_challenges: one-time challenges with a short life. Server only (RLS on, no policies, no grants to anon/authenticated).
--  3. consume_webauthn_challenge(): atomic "use once": deletes the row and says whether it was valid (right purpose, not expired).

create table if not exists public.user_passkeys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  credential_id text not null unique,          -- base64url
  public_key text not null,                    -- base64url of the COSE public key
  counter bigint not null default 0 check (counter >= 0),
  transports text[] not null default '{}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index if not exists user_passkeys_user_idx on public.user_passkeys (user_id);

alter table public.user_passkeys enable row level security;
revoke all on public.user_passkeys from anon;
revoke insert, update, truncate on public.user_passkeys from authenticated;
drop policy if exists user_passkeys_owner_select on public.user_passkeys;
create policy user_passkeys_owner_select on public.user_passkeys for select to authenticated using (user_id = auth.uid());
drop policy if exists user_passkeys_owner_delete on public.user_passkeys;
create policy user_passkeys_owner_delete on public.user_passkeys for delete to authenticated using (user_id = auth.uid());

create table if not exists public.webauthn_challenges (
  id uuid primary key default gen_random_uuid(),
  challenge text not null unique,              -- base64url
  purpose text not null check (purpose in ('register', 'login')),
  user_id uuid references auth.users(id) on delete cascade,   -- set for 'register'; null for 'login' (discoverable credentials)
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists webauthn_challenges_expires_idx on public.webauthn_challenges (expires_at);
alter table public.webauthn_challenges enable row level security;
revoke all on public.webauthn_challenges from anon, authenticated;

-- Uses a challenge ONCE. Returns true only if it exists, has the purpose, is not expired and (for 'register') belongs to the user.
-- The row is deleted either way when it matches, so a replay finds nothing. Expired rows are swept on the way.
create or replace function public.consume_webauthn_challenge(_challenge text, _purpose text, _user uuid default null)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare _hit uuid;
begin
  delete from public.webauthn_challenges where expires_at < now();
  delete from public.webauthn_challenges
   where challenge = _challenge and purpose = _purpose and expires_at >= now() and (_purpose <> 'register' or user_id = _user)
  returning id into _hit;
  return _hit is not null;
end $$;
revoke all on function public.consume_webauthn_challenge(text, text, uuid) from public, anon, authenticated;
grant execute on function public.consume_webauthn_challenge(text, text, uuid) to service_role;
