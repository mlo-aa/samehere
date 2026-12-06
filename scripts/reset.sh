#!/usr/bin/env bash
# Start samehere from zero: backup -> empty the storage buckets -> run scripts/reset.sql.
#
#   DATABASE_URL=postgresql://... SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... \
#     bash scripts/reset.sh <project-ref>
#
# It asks you to type the project ref again before it deletes anything. If the pg_dump fails, nothing is deleted.
set -euo pipefail

ref="${1:-}"
[ -n "$ref" ] || { echo "usage: bash scripts/reset.sh <project-ref>" >&2; exit 2; }
: "${DATABASE_URL:?set DATABASE_URL (the Postgres connection string of the project)}"
: "${SUPABASE_URL:?set SUPABASE_URL}"
: "${SUPABASE_SERVICE_ROLE_KEY:?set SUPABASE_SERVICE_ROLE_KEY}"
command -v pg_dump >/dev/null || { echo "pg_dump is not installed" >&2; exit 2; }
command -v psql >/dev/null || { echo "psql is not installed" >&2; exit 2; }

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
backup="backups/samehere-${ref}-${stamp}.dump"
mkdir -p backups

echo "1/3  Backup with pg_dump -> ${backup}"
# Custom format: restore with pg_restore. public + auth + storage metadata, so users and file rows can come back too.
pg_dump "$DATABASE_URL" --format=custom --no-owner --schema=public --schema=auth --schema=storage --file="$backup"
[ -s "$backup" ] || { echo "the backup is empty: stopping, nothing was deleted" >&2; exit 1; }
echo "     backup ok ($(wc -c < "$backup") bytes). Restore with: pg_restore --clean --no-owner -d \"\$DATABASE_URL\" ${backup}"

printf 'Type the project ref (%s) to DELETE all data, users and files: ' "$ref"
read -r answer
[ "$answer" = "$ref" ] || { echo "not confirmed: nothing was deleted"; exit 1; }

echo "2/3  Emptying the storage buckets through the Storage API (the buckets stay)"
for bucket in $(psql "$DATABASE_URL" -At -c "select id from storage.buckets"); do
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "${SUPABASE_URL}/storage/v1/bucket/${bucket}/empty" \
    -H "Authorization: Bearer ${SUPABASE_SERVICE_ROLE_KEY}" -H "apikey: ${SUPABASE_SERVICE_ROLE_KEY}")
  echo "     ${bucket}: HTTP ${code}"
done

echo "3/3  scripts/reset.sql"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v i_have_a_backup=yes -v target_project="$ref" -f scripts/reset.sql
echo "Done. Next: apply any pending migration, then run the demo seed (pnpm seed:orbit) if you want demo data."
