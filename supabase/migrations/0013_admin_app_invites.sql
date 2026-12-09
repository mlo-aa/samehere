-- Admin invitations use the same app-generated link + code as member invitations (0012): no emails. Incremental on top of 0005 and 0009.
--   * admin_invites.email becomes optional: an invitation made with a link has no email until someone accepts it; accepting it sets the email
--     to the account that accepted, so everything that follows (wallet link, on-chain add, activate_invited_admin) keeps matching by email.
--   * code_hash (+ the token_hash from 0009), expires_at (7 days) and accepted_by/accepted_at.
--   * accept_admin_invite(): atomic and single use, server only.
alter table public.admin_invites alter column email drop not null;
alter table public.admin_invites add column if not exists code_hash text;
alter table public.admin_invites add column if not exists expires_at timestamptz not null default now() + interval '7 days';
alter table public.admin_invites add column if not exists accepted_by uuid references auth.users(id) on delete set null;
alter table public.admin_invites add column if not exists accepted_at timestamptz;
create unique index if not exists admin_invites_code_hash_idx on public.admin_invites (code_hash) where code_hash is not null;

-- Binds the invitation to the account that accepted it. Returns the organization id, or null when it was already taken, expired, unknown,
-- locked to another email, or when that email already has another invitation in the same organization.
create or replace function public.accept_admin_invite(_invite uuid, _user uuid) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare _email text; _org uuid;
begin
  select lower(u.email) into _email from auth.users u where u.id = _user and u.email_confirmed_at is not null;
  if _email is null then return null; end if;
  update public.admin_invites set email = _email, accepted_by = _user, accepted_at = now()
   where id = _invite and accepted_at is null and expires_at > now() and (email is null or email = _email)
   returning org_id into _org;
  return _org;
exception when unique_violation then
  return null;
end $$;

revoke all on function public.accept_admin_invite(uuid, uuid) from public, anon, authenticated;
grant execute on function public.accept_admin_invite(uuid, uuid) to service_role;
