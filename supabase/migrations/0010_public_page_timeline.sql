-- 0010: public community profile, impact evidence and the request timeline. Additive and idempotent: safe to apply twice.
--  * organizations.slug / public_page / links: /c/<slug> exists only while an admin turns the profile on (organizations_update + is_admin guard writes).
--  * funds.public_profile / budget_units: a fund appears on the profile only when an admin marks it public.
--  * fund_photos / fund_metrics: impact evidence per fund. Members read, admins write; the public (anon) reads only rows of a public fund
--    of an organization whose profile is on. Nothing else is ever readable by anon.
--  * advance_expense also writes an audit event, so the timeline can say WHEN a request became approved or rejected.

-- ---------------------------------------------------------------- organizations
alter table public.organizations add column if not exists slug text;
alter table public.organizations add column if not exists public_page boolean not null default false;
alter table public.organizations add column if not exists links jsonb not null default '[]'::jsonb;

alter table public.organizations drop constraint if exists organizations_slug_format;
alter table public.organizations add constraint organizations_slug_format
  check (slug is null or (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 48));
create unique index if not exists organizations_slug_key on public.organizations (slug) where slug is not null;
alter table public.organizations drop constraint if exists organizations_links_shape;
alter table public.organizations add constraint organizations_links_shape
  check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 5);

-- ---------------------------------------------------------------- funds
alter table public.funds add column if not exists public_profile boolean not null default false;
alter table public.funds add column if not exists budget_units text;
alter table public.funds drop constraint if exists funds_budget_units_format;
alter table public.funds add constraint funds_budget_units_format check (budget_units is null or budget_units ~ '^[0-9]{1,30}$');
alter table public.funds drop constraint if exists funds_id_org_key;
alter table public.funds add constraint funds_id_org_key unique (id, org_id); -- lets child rows prove fund and organization agree

-- ---------------------------------------------------------------- photos and metrics
create table if not exists public.fund_photos (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  fund_id uuid not null,
  path text not null,
  caption text check (caption is null or char_length(caption) <= 140),
  created_at timestamptz not null default now(),
  foreign key (fund_id, org_id) references public.funds (id, org_id) on delete cascade,
  -- exactly what the server writes: '<org id>/<fund id>/photo-<12 hex>.webp'
  constraint fund_photos_path_exact check (path ~ ('^' || org_id::text || '/' || fund_id::text || '/photo-[0-9a-f]{12}\.webp$'))
);
create index if not exists fund_photos_fund_idx on public.fund_photos (fund_id, created_at);

create table if not exists public.fund_metrics (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  fund_id uuid not null,
  position int not null check (position between 0 and 5), -- at most 6 per fund: six positions, each used once
  value text not null check (char_length(value) between 1 and 24),
  label text not null check (char_length(label) between 1 and 60),
  foreign key (fund_id, org_id) references public.funds (id, org_id) on delete cascade,
  unique (fund_id, position)
);

-- Is this fund shown on a public profile? (security definer: anon cannot read funds or organizations directly)
create or replace function public.fund_is_public(_fund uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.funds f join public.organizations o on o.id = f.org_id
                 where f.id = _fund and f.public_profile and o.public_page)
$$;
grant execute on function public.fund_is_public(uuid) to anon, authenticated;

alter table public.fund_photos enable row level security;
alter table public.fund_metrics enable row level security;
revoke all on table public.fund_photos, public.fund_metrics from anon, authenticated;
grant select on table public.fund_photos, public.fund_metrics to anon;
grant select, insert, update, delete on table public.fund_photos, public.fund_metrics to authenticated;

do $$ declare t text; begin
  foreach t in array array['fund_photos','fund_metrics'] loop
    execute format('drop policy if exists %I on public.%I', t || '_member_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_member(org_id) or public.fund_is_public(fund_id))', t || '_member_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_public_read', t);
    execute format('create policy %I on public.%I for select to anon using (public.fund_is_public(fund_id))', t || '_public_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.is_admin(org_id))', t || '_admin_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.is_admin(org_id)) with check (public.is_admin(org_id))', t || '_admin_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.is_admin(org_id))', t || '_admin_delete', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- storage: public-read bucket `fund-photos`, paths org_id/fund_id/file
-- Public read means anyone with a file's URL can see it. Only admins of that organization write or delete; the server only ever
-- stores a re-encoded WebP (no EXIF, no GPS) of at most 2 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('fund-photos', 'fund-photos', true, 2097152, array['image/webp'])
  on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/webp'];

drop policy if exists fund_photos_select on storage.objects;
create policy fund_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'fund-photos' and public.is_admin(public.logo_org(name)));
drop policy if exists fund_photos_insert on storage.objects;
create policy fund_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'fund-photos' and public.is_admin(public.logo_org(name)));
drop policy if exists fund_photos_delete on storage.objects;
create policy fund_photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'fund-photos' and public.is_admin(public.logo_org(name)));

-- ---------------------------------------------------------------- timeline: when did a request become approved or rejected?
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
