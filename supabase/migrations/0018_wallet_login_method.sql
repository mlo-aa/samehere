-- 0018: which Pollar login method a wallet was linked with.
--
-- Pollar gives a DIFFERENT wallet to the same person depending on how they sign in (Google vs email code). The first method that linked a wallet is
-- remembered here, so a later sign-in with another method can say "sign in with <method>, like the first time" instead of a generic error.
-- Informational only: it never decides who owns a wallet (the SEP-53 signature does) and it does not change the rule that a wallet that is a
-- member of a shared account cannot be relinked. Existing rows stay null (method unknown).

alter table public.user_wallets add column if not exists login_method text;
alter table public.user_wallets drop constraint if exists user_wallets_login_method_check;
alter table public.user_wallets add constraint user_wallets_login_method_check check (login_method is null or login_method in ('email', 'google', 'github', 'oidc'));

-- Service-only. force = true when the link itself was replaced (a new wallet, so a new method); otherwise the first recorded method is kept.
create or replace function public.set_wallet_login_method(_user uuid, _method text, _force boolean default false)
  returns void language plpgsql security definer set search_path = '' as $$
begin
  if _user is null or _method is null or _method not in ('email', 'google', 'github', 'oidc') then return; end if;
  update public.user_wallets w set login_method = case when _force then _method else coalesce(w.login_method, _method) end where w.user_id = _user;
end $$;
revoke all on function public.set_wallet_login_method(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.set_wallet_login_method(uuid, text, boolean) to service_role;
