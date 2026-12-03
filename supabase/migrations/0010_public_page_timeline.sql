-- 0010: public transparency page and request timeline. Idempotent: safe to apply twice.
--  * organizations.slug / public_page: /c/<slug> exists only while an admin turns it on (organizations_update + is_admin already guard writes).
--  * advance_expense also writes an audit event, so the timeline can say WHEN a request became approved or rejected.

alter table public.organizations add column if not exists slug text;
alter table public.organizations add column if not exists public_page boolean not null default false;

alter table public.organizations drop constraint if exists organizations_slug_format;
alter table public.organizations add constraint organizations_slug_format
  check (slug is null or (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 48));
create unique index if not exists organizations_slug_key on public.organizations (slug) where slug is not null;

create or replace function public.advance_expense(_expense uuid, _from text, _to text)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare _n int; _org uuid;
begin
  if (_from, _to) not in (('propuesto','aprobado'), ('propuesto','rechazado'), ('aprobado','rechazado')) then
    raise exception 'transition % -> % is not allowed', _from, _to;
  end if;
  update public.expenses set status = _to where id = _expense and status = _from returning org_id into _org;
  get diagnostics _n = row_count;
  if _n = 1 then
    update public.proposals set status = case _to when 'aprobado' then 'aprobada' else 'rechazada' end where expense_id = _expense;
    insert into public.events (org_id, actor, type, payload)
    values (_org, 'verifier', case _to when 'aprobado' then 'expense.approved' else 'expense.rejected' end, jsonb_build_object('expense_id', _expense));
  end if;
  return _n = 1;
end $$;
