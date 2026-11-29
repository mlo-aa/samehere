-- An organization can start with only its creator and add admins 2 and 3 later, by email. Idempotent: safe to run more than once.
-- NOT applied by the pull request: the owner applies it. Existing organizations keep working: they declare 2 of 3 (the default)
-- and their multisig already has 3 members and threshold 2 on the chain.
--
--  1. organizations.declared_threshold / declared_members: the team the organization PROMISES. Payments are allowed only when the
--     chain (the multisig) matches it. Written by the server (service role) only.
--  2. admin_invites: "this email will be an admin". It grants nothing by itself: an admin is a member of the multisig ON THE CHAIN.
--     It only lets that email, once signed in with a confirmed address, link its Pollar wallet and be recognised as that member.
--  3. activate_invited_admin(): the service-only step that turns a verified on-chain member into an admin of the organization.

alter table public.organizations add column if not exists declared_threshold int not null default 2;
alter table public.organizations add column if not exists declared_members int not null default 3;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'organizations_declared_team_check') then
    alter table public.organizations add constraint organizations_declared_team_check
      check (declared_threshold >= 1 and declared_members >= declared_threshold);
  end if;
end $$;

create or replace function public.guard_organizations() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_service() and (new.chain, new.multisig_ref, new.treasury_address, new.asset, new.threshold, new.created_by, new.declared_threshold, new.declared_members)
     is distinct from (old.chain, old.multisig_ref, old.treasury_address, old.asset, old.threshold, old.created_by, old.declared_threshold, old.declared_members) then
    raise exception 'chain configuration of an organization is immutable';
  end if;
  return new;
end $$;

create table if not exists public.admin_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(email) <= 254),
  invited_by uuid not null references auth.users(id),
  wallet text,                       -- the Solana wallet Pollar reports for that email (set by the server)
  wallet_linked_at timestamptz,
  added_on_chain_at timestamptz,     -- set by the server after it READ the wallet as a multisig member
  created_at timestamptz not null default now(),
  unique (org_id, email)
);
create index if not exists admin_invites_email_idx on public.admin_invites (email);

alter table public.admin_invites enable row level security;
revoke all on public.admin_invites from anon;
revoke insert, update, delete, truncate on public.admin_invites from authenticated;
drop policy if exists admin_invites_admin_select on public.admin_invites;
create policy admin_invites_admin_select on public.admin_invites for select to authenticated using (public.is_admin(org_id));

-- An invited admin becomes a member with role admin. Service only; the server has already checked, on the chain, that the
-- wallet is a multisig member, and with Pollar that the wallet belongs to the confirmed email.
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
  values (_org, _user::text, 'admin.activated', jsonb_build_object('wallet', _wallet, 'method', 'pollar-email'));
  return _id;
end $$;

revoke all on function public.activate_invited_admin(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.activate_invited_admin(uuid, uuid, text, text) to service_role;

-- The only thing an invited admin can learn before the server checks anything: "something is pending for my email".
create or replace function public.has_pending_admin_invite() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_invites i where i.email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
revoke all on function public.has_pending_admin_invite() from public, anon;
grant execute on function public.has_pending_admin_invite() to authenticated;
