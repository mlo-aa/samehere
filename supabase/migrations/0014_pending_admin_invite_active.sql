-- The "You were invited to be an admin" notice must go away once the person IS an admin: the invitation row stays (it records who joined),
-- so "pending" now means: not yet added on chain and the account is not already an admin of that organization.
create or replace function public.has_pending_admin_invite() returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.admin_invites i
     where i.email = lower(coalesce(auth.jwt() ->> 'email', ''))
       and i.added_on_chain_at is null
       and not exists (select 1 from public.members m where m.org_id = i.org_id and m.user_id = auth.uid() and m.role = 'admin')
  )
$$;
revoke all on function public.has_pending_admin_invite() from public, anon;
grant execute on function public.has_pending_admin_invite() to authenticated;
