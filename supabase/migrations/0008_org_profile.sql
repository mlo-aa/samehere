-- 0008: optional community profile. A short description and a logo. Nothing here is required: an organization without them shows
-- its initials on the brand color. Idempotent: safe to apply twice.

alter table public.organizations add column if not exists description text;
alter table public.organizations add column if not exists logo_path text;

alter table public.organizations drop constraint if exists organizations_description_len;
alter table public.organizations add constraint organizations_description_len
  check (description is null or char_length(description) <= 280);
-- A logo path is exactly '<this organization's id>/logo-<12 hex>.png' (what the server writes): no other folder, no '..', no other name.
alter table public.organizations drop constraint if exists organizations_logo_path_own_folder;
alter table public.organizations drop constraint if exists organizations_logo_path_exact;
alter table public.organizations add constraint organizations_logo_path_exact
  check (logo_path is null or logo_path ~ ('^' || id::text || '/logo-[0-9a-f]{12}\.png$'));
-- (Admins already edit their organization through organizations_update, which is_admin guards; guard_organizations only freezes the chain fields.)

-- ---------------------------------------------------------------- storage: public-read bucket `org-logos`, paths org_id/file
-- Public read means anyone with the file's URL can see it (logos are shown on public report pages). Only admins of that organization
-- write or delete, and the server only ever stores a processed 512x512 PNG of at most 1 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('org-logos', 'org-logos', true, 1048576, array['image/png'])
  on conflict (id) do update set public = true, file_size_limit = 1048576, allowed_mime_types = array['image/png'];

-- The organization a logo path belongs to (first folder), or null when it does not look like one.
create or replace function public.logo_org(_name text) returns uuid
  language sql immutable set search_path = '' as $$
  select case when split_part(_name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(_name, '/', 1)::uuid end
$$;
grant execute on function public.logo_org(text) to authenticated;

-- Reading through the public URL needs no policy. These let ADMINS of that organization manage the files (the storage API reads a
-- row before it deletes it, so delete needs select too).
drop policy if exists org_logos_select on storage.objects;
create policy org_logos_select on storage.objects for select to authenticated
  using (bucket_id = 'org-logos' and public.is_admin(public.logo_org(name)));
drop policy if exists org_logos_insert on storage.objects;
create policy org_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'org-logos' and public.is_admin(public.logo_org(name)));
drop policy if exists org_logos_delete on storage.objects;
create policy org_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos' and public.is_admin(public.logo_org(name)));
