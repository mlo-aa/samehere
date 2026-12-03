-- Acceptance links for invitations. The link carries a random token; only its SHA-256 is stored (server writes and reads it with the
-- service role). The token grants nothing by itself: it opens a page that emails the invited address a sign-in link, and the existing
-- rule still applies (an invitation is claimed only by a session that came from an email link to that very address).
alter table public.pending_invites add column if not exists token_hash text;
alter table public.admin_invites add column if not exists token_hash text;
create unique index if not exists pending_invites_token_hash_idx on public.pending_invites (token_hash) where token_hash is not null;
create unique index if not exists admin_invites_token_hash_idx on public.admin_invites (token_hash) where token_hash is not null;
