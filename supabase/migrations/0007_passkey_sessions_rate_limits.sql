-- 0007: two server-only tables for the passkeys feature. Nothing here is readable or writable from the browser: RLS is on with NO
-- policies, anon/authenticated have no grants, and only the service role (our server) touches them.

-- 1) Which Supabase sessions were created by a passkey. A passkey proves "this is the person who registered it", NOT "this person
--    controls the mailbox", so such a session must never claim email invitations. This used to be a cookie; a cookie can be lost or
--    dropped by the browser, so the server now keeps the fact itself, keyed by the session_id claim of the access token.
create table if not exists public.passkey_sessions (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists passkey_sessions_user_idx on public.passkey_sessions (user_id);
create index if not exists passkey_sessions_created_idx on public.passkey_sessions (created_at);
alter table public.passkey_sessions enable row level security;
revoke all on public.passkey_sessions from anon, authenticated;
grant select, insert, delete on public.passkey_sessions to service_role;

-- Registers a passkey session and sweeps rows older than 90 days (a refresh token never outlives that in practice).
create or replace function public.record_passkey_session(_session uuid, _user uuid)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.passkey_sessions where created_at < now() - interval '90 days';
  insert into public.passkey_sessions (session_id, user_id) values (_session, _user) on conflict (session_id) do nothing;
end $$;
revoke all on function public.record_passkey_session(uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_passkey_session(uuid, uuid) to service_role;

-- 2) Rate limit shared by every server instance: one counter per key and fixed time window. The function is atomic (one upsert), so
--    concurrent instances cannot undercount. A fixed window can let through up to twice the limit across a window boundary.
create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- true = allowed (and counted); false = over the limit.
create or replace function public.take_rate_limit(_key text, _max integer, _window_seconds integer)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare _start timestamptz; _n integer;
begin
  if _key is null or length(_key) > 200 or _max < 1 or _window_seconds < 1 then raise exception 'invalid rate limit call'; end if;
  _start := to_timestamp(floor(extract(epoch from now()) / _window_seconds) * _window_seconds);
  delete from public.rate_limits where window_start < now() - make_interval(secs => greatest(_window_seconds * 2, 3600));
  insert into public.rate_limits as r (key, window_start, hits) values (_key, _start, 1)
    on conflict (key, window_start) do update set hits = r.hits + 1
    returning r.hits into _n;
  return _n <= _max;
end $$;
revoke all on function public.take_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.take_rate_limit(text, integer, integer) to service_role;
