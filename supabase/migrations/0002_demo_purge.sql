-- Apply after 0001_init.sql. Lets the demo reset delete a demo organization, and nothing else.
--
-- `events` is append-only, and that trigger also fires for the cascade of a deleted organization, so an organization
-- that has events could never be deleted. This function is the single, narrow exception: service role only, and only
-- for organizations whose name ends with "(demo)". Real organizations still cannot be deleted or have events removed.

create or replace function public.events_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and current_setting('app.purging_demo', true) = 'on' then
    return old;
  end if;
  raise exception 'events is append-only';
end $$;

create function public.purge_demo_organization(_org uuid) returns boolean
  language plpgsql security definer set search_path = '' as $$
declare _name text;
begin
  select o.name into _name from public.organizations o where o.id = _org;
  if _name is null then return false; end if;
  if _name not like '%(demo)' then
    raise exception 'only demo organizations can be purged' using errcode = '42501';
  end if;
  perform set_config('app.purging_demo', 'on', true);               -- transaction-local
  delete from public.proposals where expense_id in (select e.id from public.expenses e where e.org_id = _org);
  delete from public.organizations where id = _org;                  -- cascades to members, funds, incomes, expenses, events
  perform set_config('app.purging_demo', 'off', true);
  return true;
end $$;

revoke all on function public.purge_demo_organization(uuid) from public, anon, authenticated;
grant execute on function public.purge_demo_organization(uuid) to service_role;
