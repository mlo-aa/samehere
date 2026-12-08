-- 0019: one-time challenges for "sign in with the wallet" (the email code of Pollar opens samehere too).
--
-- Like wallet_nonces, but for someone who has no samehere session yet, so there is no user to tie it to: the challenge is bound to the wallet
-- address and a purpose. Server only (service role); RLS on with no policies, so nobody reads it from the client.

create table if not exists public.login_nonces (
  nonce text primary key,
  wallet text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);
alter table public.login_nonces enable row level security;
revoke all on public.login_nonces from anon, authenticated;
create index if not exists login_nonces_expires_idx on public.login_nonces (expires_at);

create or replace function public.issue_login_nonce(_wallet text, _ttl_seconds int default 300)
  returns table (nonce text, issued_at timestamptz, expires_at timestamptz)
  language plpgsql security definer set search_path = '' as $$
declare _n text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if coalesce(btrim(_wallet), '') = '' then raise exception 'wallet is required'; end if;
  delete from public.login_nonces l where l.consumed_at is not null or l.expires_at < now() - interval '1 day';
  if (select count(*) from public.login_nonces l where l.wallet = _wallet and l.consumed_at is null and l.expires_at > now()) >= 10 then
    raise exception 'too many pending challenges' using errcode = '54000';
  end if;
  return query
    insert into public.login_nonces (nonce, wallet, expires_at) values (_n, _wallet, now() + make_interval(secs => _ttl_seconds))
    returning login_nonces.nonce, login_nonces.issued_at, login_nonces.expires_at;
end $$;

-- One statement: matches an unused, unexpired nonce of this wallet and burns it. Of N concurrent uses exactly one wins.
create or replace function public.consume_login_nonce(_wallet text, _nonce text)
  returns table (issued_at timestamptz, expires_at timestamptz)
  language sql security definer set search_path = '' as $$
  update public.login_nonces l set consumed_at = now()
  where l.nonce = _nonce and l.wallet = _wallet and l.consumed_at is null and l.expires_at > now()
  returning l.issued_at, l.expires_at;
$$;

revoke all on function public.issue_login_nonce(text, int), public.consume_login_nonce(text, text) from public, anon, authenticated;
grant execute on function public.issue_login_nonce(text, int), public.consume_login_nonce(text, text) to service_role;
