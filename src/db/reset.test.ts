// scripts/reset.sql, tried on a throwaway in-memory Postgres (PGlite) that has the real migrations: it must delete every row of every public
// table, the users and the file rows, and keep the schema, the RLS policies and the buckets. The script itself is never run on a real database here.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let db: PGlite;
const MIGRATIONS = fs.readdirSync(path.resolve(process.cwd(), "supabase/migrations")).filter((f) => f.endsWith(".sql")).sort();
const U = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const G = "G" + "A".repeat(55);

/** The SQL between BEGIN and COMMIT of reset.sql, without the psql-only guard lines (PGlite is not psql). */
const resetBody = () => {
  const sql = fs.readFileSync(path.resolve(process.cwd(), "scripts/reset.sql"), "utf8");
  const body = sql.slice(sql.indexOf("\nbegin;") , sql.lastIndexOf("commit;") + "commit;".length);
  return body.split("\n").filter((l) => !l.trimStart().startsWith("\\") && !l.includes("\\gset")).join("\n");
};

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now());
    create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user) $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', nullif(current_setting('request.jwt.claim.email', true), '')) $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean not null default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid);
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;
    grant all on all tables in schema storage to authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  `);
  for (const m of MIGRATIONS) await db.exec(fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations", m), "utf8"));
  await db.query(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await db.exec(`
    insert into auth.users (id, email) values ('${U}', 'ana@orbit.test');
    insert into auth.sessions (user_id) values ('${U}');
    insert into organizations (id, name, multisig_ref, treasury_address, asset, threshold, created_by) values ('${ORG}','Orbit','C1','C1','{"code":"USDC","id":"X","decimals":7}',1,'${U}');
    insert into members (org_id, user_id, display_name, role, wallet, wallet_verified_at) values ('${ORG}','${U}','Ana','admin','${G}', now());
    insert into funds (org_id, name) values ('${ORG}','Fund');
    insert into events (org_id, actor, type) values ('${ORG}','seed','seed');
    select save_user_wallet('${U}', '${G}', 'cred', '04' || repeat('a', 128), 'tx', 1, 'wasm');
    select link_user_wallet('${U}', '${G}');
    insert into storage.objects (bucket_id, name) values ('receipts', '${ORG}/x/receipt.pdf');
  `);
});
afterAll(async () => { await db.close(); });

const count = async (sql: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${sql}`)).rows[0].n;

describe("scripts/reset.sql", () => {
  it("is guarded: it will not run without the backup flag, and never touches the schema", () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "scripts/reset.sql"), "utf8");
    expect(sql).toMatch(/i_have_a_backup/);
    expect(sql).not.toMatch(/\b(drop|alter)\s+(table|schema|policy|function)\b/i);
    expect(sql).not.toMatch(/drop\s+table|disable\s+row\s+level/i);
  });
  it("starts from a database that has data (so the next test means something)", async () => {
    expect(await count("public.organizations")).toBe(1);
    expect(await count("public.members")).toBe(1);
    expect(await count("public.user_wallets")).toBe(1);
    expect(await count("auth.users")).toBe(1);
    expect(await count("storage.objects")).toBe(1);
  });
  it("empties every public table, the users and the file rows, and keeps schema, RLS and buckets", async () => {
    const policiesBefore = await count("pg_policies where schemaname = 'public'");
    const tablesBefore = await count("pg_tables where schemaname = 'public'");
    const bucketsBefore = await count("storage.buckets");
    expect(policiesBefore).toBeGreaterThan(10);
    expect(bucketsBefore).toBeGreaterThanOrEqual(3);

    await db.exec(resetBody());

    for (const t of ["organizations", "members", "funds", "events", "user_wallets", "user_passkeys", "admin_invites", "wallet_nonces", "fund_photos"]) expect(await count(`public.${t}`), t).toBe(0);
    expect(await count("auth.users")).toBe(0);
    expect(await count("auth.sessions")).toBe(0);
    expect(await count("storage.objects")).toBe(0);
    expect(await count("pg_policies where schemaname = 'public'")).toBe(policiesBefore);
    expect(await count("pg_tables where schemaname = 'public'")).toBe(tablesBefore);
    expect(await count("pg_tables where schemaname = 'public' and not rowsecurity")).toBe(0);
    expect(await count("storage.buckets")).toBe(bucketsBefore);
  });
  it("leaves a database that works: the same kind of rows can be created again", async () => {
    await db.exec(`insert into auth.users (id, email) values ('${U}', 'ana@orbit.test')`);
    await db.query(`select save_user_wallet('${U}', '${G}', 'cred', '04' || repeat('a', 128), 'tx', 1, 'wasm')`);
    await db.query(`select link_user_wallet('${U}', '${G}')`);
    expect(await count("public.user_wallets")).toBe(1);
  });
});
