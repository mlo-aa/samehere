-- samehere: start from zero. DO NOT RUN THIS BY HAND ON A DATABASE YOU CARE ABOUT. It is meant to be run by scripts/reset.sh,
-- which makes a pg_dump backup first and refuses to continue if the backup fails.
--
-- What it does
--   * deletes ALL rows of EVERY table in the public schema (organizations, members, funds, incomes, expenses, proposals, signatures,
--     events, invitations, passkeys, wallets, nonces, rate limits, photos, metrics...);
--   * deletes ALL users of Supabase Auth (auth.users, and with them identities, sessions and refresh tokens);
--   * empties the storage buckets (the rows of storage.objects). Run scripts/reset.sh to free the files themselves: it empties the
--     buckets through the Storage API first, because deleting rows alone can leave the file bytes behind in the object store.
-- What it keeps
--   * the schema: tables, columns, constraints, indexes, functions, triggers;
--   * RLS: every policy, grant and "enable row level security";
--   * the storage buckets themselves (receipts, org-logos, fund-photos...), with their limits and allowed types.
--
-- It cannot be run by accident: you must set the variables below on the psql command line, e.g.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v i_have_a_backup=yes -v target_project=<your project ref> -f scripts/reset.sql


\set ON_ERROR_STOP on
\if :{?i_have_a_backup}
\else
  \echo 'Refusing to run: pass -v i_have_a_backup=yes (and make the backup first: scripts/reset.sh does it for you).'
  \quit 1
\endif
\if :{?target_project}
\else
  \echo 'Refusing to run: pass -v target_project=<project ref> so the script can check where it is connected.'
  \quit 1
\endif

begin;

-- (The variables above only stop an accidental run. The real safety is in scripts/reset.sh: backup first, then the project ref typed by hand.)
select current_database() as database \gset
\echo 'Resetting database ' :database ' (project ' :target_project ')'

-- 1. every table of the public schema, data only (the structure stays). CASCADE follows foreign keys; RESTART IDENTITY resets sequences.
do $$
declare r record; n int := 0;
begin
  for r in select tablename from pg_tables where schemaname = 'public' order by tablename loop
    execute format('truncate table public.%I restart identity cascade', r.tablename);
    n := n + 1;
  end loop;
  raise notice 'emptied % tables of the public schema', n;
end $$;

-- 2. the people. Everything that points at auth.users with ON DELETE CASCADE goes with them.
delete from auth.users;

-- 3. the files. The buckets stay; only their rows go (see the note at the top about the file bytes).
delete from storage.objects;

-- 4. a receipt of what is left, so the output shows the reset worked.
do $$
declare r record; left_rows bigint;
begin
  for r in select tablename from pg_tables where schemaname = 'public' order by tablename loop
    execute format('select count(*) from public.%I', r.tablename) into left_rows;
    if left_rows <> 0 then raise exception 'public.% still has % rows', r.tablename, left_rows; end if;
  end loop;
  if exists (select 1 from auth.users) then raise exception 'auth.users is not empty'; end if;
  if exists (select 1 from storage.objects) then raise exception 'storage.objects is not empty'; end if;
  raise notice 'reset done: public tables, auth users and storage objects are empty; % buckets kept', (select count(*) from storage.buckets);
end $$;

commit;
