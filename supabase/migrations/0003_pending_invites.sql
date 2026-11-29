-- Simple invitations: an admin writes "this email may join as solicitante or lector". No tokens, no emails sent.
-- The invite is turned into a membership by the SERVER (service_role) when that email signs in with a confirmed address,
-- or when an admin approves it for an account whose email is not confirmed yet. Admins are never created here.

create table public.pending_invites (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' and length(email) <= 254),
  role text not null check (role in ('solicitante', 'lector')),   -- never 'admin'
  invited_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (org_id, email)
);
create index on public.pending_invites (email);

alter table public.pending_invites enable row level security;
revoke all on public.pending_invites from anon;

-- Only admins of the org read and write its invites. Nobody else, not even the invited person.
create policy pending_invites_admin_select on public.pending_invites for select to authenticated using (public.is_admin(org_id));
create policy pending_invites_admin_insert on public.pending_invites for insert to authenticated
  with check (public.is_admin(org_id) and invited_by = auth.uid());
create policy pending_invites_admin_update on public.pending_invites for update to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id) and invited_by = auth.uid());
create policy pending_invites_admin_delete on public.pending_invites for delete to authenticated using (public.is_admin(org_id));

-- The only thing an invitee can learn: "there is something pending for my email" (no organization, no role).
create function public.has_pending_invite() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.pending_invites i where i.email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;

-- Turns every invite for this user's email into a membership and deletes it. Idempotent. Only with a CONFIRMED email.
create function public.accept_invites_for_user(_user uuid) returns integer
  language plpgsql security definer set search_path = '' as $$
declare _email text; _confirmed timestamptz; _n integer := 0; _inv record;
begin
  select lower(u.email), u.email_confirmed_at into _email, _confirmed from auth.users u where u.id = _user;
  if _email is null or _confirmed is null then return 0; end if;
  for _inv in select * from public.pending_invites where email = _email order by created_at loop
    insert into public.members (org_id, user_id, display_name, role)
    values (_inv.org_id, _user, split_part(_email, '@', 1), _inv.role)
    on conflict (org_id, user_id) do nothing;          -- already a member: keep the existing role, never escalate
    delete from public.pending_invites where id = _inv.id;
    insert into public.events (org_id, actor, type, payload)
    values (_inv.org_id, _user::text, 'invite.accepted', jsonb_build_object('role', _inv.role));
    _n := _n + 1;
  end loop;
  return _n;
end $$;

-- An admin approves an invite for an account whose email is NOT confirmed. The server checks the caller is an admin first.
create function public.approve_invite(_invite uuid, _approved_by uuid) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare _inv public.pending_invites; _user uuid; _member uuid;
begin
  select * into _inv from public.pending_invites where id = _invite;
  if _inv.id is null then raise exception 'invite not found' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.members m where m.org_id = _inv.org_id and m.user_id = _approved_by and m.role = 'admin') then
    raise exception 'only an admin of the organization can approve' using errcode = '42501';
  end if;
  select u.id into _user from auth.users u where lower(u.email) = _inv.email limit 1;
  if _user is null then raise exception 'there is no account with that email yet' using errcode = 'P0002'; end if;
  insert into public.members (org_id, user_id, display_name, role)
  values (_inv.org_id, _user, split_part(_inv.email, '@', 1), _inv.role)
  on conflict (org_id, user_id) do nothing
  returning id into _member;
  delete from public.pending_invites where id = _inv.id;
  insert into public.events (org_id, actor, type, payload)
  values (_inv.org_id, _approved_by::text, 'invite.approved', jsonb_build_object('role', _inv.role));
  return _member;
end $$;

-- For the admin screen: does an account exist for this email, and is it confirmed?
create function public.invite_account_status(_emails text[]) returns table (email text, confirmed boolean)
  language sql stable security definer set search_path = '' as $$
  select lower(u.email), u.email_confirmed_at is not null from auth.users u where lower(u.email) = any (_emails)
$$;

revoke all on function public.accept_invites_for_user(uuid), public.approve_invite(uuid, uuid), public.invite_account_status(text[])
  from public, anon, authenticated;
grant execute on function public.accept_invites_for_user(uuid), public.approve_invite(uuid, uuid), public.invite_account_status(text[]) to service_role;
revoke all on function public.has_pending_invite() from public, anon;
grant execute on function public.has_pending_invite() to authenticated;
