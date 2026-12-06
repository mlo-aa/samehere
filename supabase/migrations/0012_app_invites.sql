-- App-generated invitations (no emails from Supabase). An admin creates a row; the server hands the admin a link and an 8-character code.
--   * token = 8-char code + a random secret. Only SHA-256 hashes are stored (of the code, and of the whole token), never the link itself.
--   * single use, expires after 7 days. `email` is optional: when set, only that address can accept it.
--   * written and redeemed ONLY by the server (service_role). Admins of the organization can read their own org's rows (to list and revoke them).
create table public.invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  role text not null check (role in ('solicitante', 'lector')),            -- never 'admin': admins are proven with a wallet signature
  email text check (email is null or (email = lower(btrim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(email) <= 254)),
  code_hash text not null,
  token_hash text not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null
);
create unique index invites_code_hash_idx on public.invites (code_hash);
create unique index invites_token_hash_idx on public.invites (token_hash);
create index invites_org_idx on public.invites (org_id, created_at desc);

alter table public.invites enable row level security;
revoke all on public.invites from anon;
revoke insert, update, delete, truncate on public.invites from authenticated;
create policy invites_admin_select on public.invites for select to authenticated using (public.is_admin(org_id));
-- No insert/update/delete policy: only service_role (which bypasses RLS) writes.

-- Redeems an invitation for a user, atomically: the UPDATE ... RETURNING lets exactly one caller win, so a code works once even if two
-- requests arrive together. Returns the organization id, or null when the invitation is used, expired, unknown or locked to another email.
create function public.accept_app_invite(_invite uuid, _user uuid) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare _inv public.invites; _email text;
begin
  select lower(u.email) into _email from auth.users u where u.id = _user;
  if _email is null then return null; end if;
  update public.invites set used_at = now(), used_by = _user
   where id = _invite and used_at is null and expires_at > now() and (email is null or email = _email)
   returning * into _inv;
  if _inv.id is null then return null; end if;
  insert into public.members (org_id, user_id, display_name, role)
  values (_inv.org_id, _user, 'Member', _inv.role)
  on conflict (org_id, user_id) do nothing;            -- already a member: keep the existing role, never escalate
  insert into public.events (org_id, actor, type, payload)
  values (_inv.org_id, _user::text, 'invite.accepted', jsonb_build_object('role', _inv.role));
  return _inv.org_id;
end $$;

revoke all on function public.accept_app_invite(uuid, uuid) from public, anon, authenticated;
grant execute on function public.accept_app_invite(uuid, uuid) to service_role;
