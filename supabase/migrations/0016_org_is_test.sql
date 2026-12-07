-- Test organizations. Lets the private metrics page (/admin/metrics) leave out organizations made for tests and demos, without deleting anything.
-- Idempotent: safe to run more than once. NOT applied by the pull request: the owner applies it in the Supabase SQL editor.
--
-- Nothing changes for people using the app: the column is read only by the metrics page (service role). Default false, so every
-- existing organization keeps counting until you mark it.
alter table public.organizations add column if not exists is_test boolean not null default false;

-- Mark test organizations by name or id, for example:
--   update public.organizations set is_test = true where name ilike '%test%' or name ilike '%demo%' or name ilike 'Orbit%';
--   update public.organizations set is_test = true where id in ('<uuid>', '<uuid>');
-- To count one again: update public.organizations set is_test = false where id = '<uuid>';
