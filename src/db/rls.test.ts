// Row level security tests: the REAL migration runs on an in-memory Postgres (PGlite) with a minimal
// stub of Supabase's `auth` and `storage` schemas. Users are simulated with request.jwt.claim.* settings.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let db: PGlite;

const U = {
  alice: "00000000-0000-4000-8000-00000000a001", // admin of org A
  bob: "00000000-0000-4000-8000-00000000b001",   // solicitante of org A
  carol: "00000000-0000-4000-8000-00000000c001", // lector of org A
  dave: "00000000-0000-4000-8000-00000000d001",  // admin of org B
  eve: "00000000-0000-4000-8000-00000000e001",   // no organization
  bobby: "00000000-0000-4000-8000-00000000b002", // second solicitante of org A
};
const ORG_A = "10000000-0000-4000-8000-00000000000a";
const ORG_B = "10000000-0000-4000-8000-00000000000b";
const M = { alice: "20000000-0000-4000-8000-00000000a001", bob: "20000000-0000-4000-8000-00000000b001", carol: "20000000-0000-4000-8000-00000000c001", dave: "20000000-0000-4000-8000-00000000d001", bobby: "20000000-0000-4000-8000-00000000b002" };
const FUND_A = "30000000-0000-4000-8000-00000000000a";
const FUND_B = "30000000-0000-4000-8000-00000000000b";
const INC_A = "40000000-0000-4000-8000-00000000000a";
const INC_B = "40000000-0000-4000-8000-00000000000b";
const EXP_BOB = "50000000-0000-4000-8000-0000000000b1";
const EXP_ALICE = "50000000-0000-4000-8000-0000000000a1";
const EXP_BOBBY = "50000000-0000-4000-8000-0000000000b2";
const EXP_DAVE = "50000000-0000-4000-8000-0000000000d1";
const PROP_A = "60000000-0000-4000-8000-00000000000a";
const PROP_B = "60000000-0000-4000-8000-00000000000b";

type Who = { uid?: string; role?: "authenticated" | "anon" | "service_role" };
async function as<T>(who: Who, fn: () => Promise<T>): Promise<T> {
  const role = who.role ?? "authenticated";
  await db.exec(`set role ${role}`);
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claim.role', $2, false)`, [who.uid ?? "", role]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query(`select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claim.role', '', false)`);
  }
}
const count = async (table: string) => ((await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0].n);
const as_ = (uid: string) => ({ uid });

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz default now());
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
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  for (const m of ["0001_init.sql", "0002_demo_purge.sql", "0003_pending_invites.sql", "0004_invites_server_only.sql", "0005_org_admins_later.sql", "0006_passkeys.sql", "0007_passkey_sessions_rate_limits.sql", "0008_org_profile.sql", "0009_invite_links.sql", "0010_public_page_timeline.sql", "0011_user_wallets.sql", "0012_app_invites.sql", "0013_admin_app_invites.sql", "0014_pending_admin_invite_active.sql", "0015_team_rotation.sql", "0017_admin_invite_accept_atomic.sql", "0018_wallet_login_method.sql", "0019_login_nonces.sql"]) await db.exec(fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations", m), "utf8"));
  await db.query(`select set_config('request.jwt.claim.role', 'service_role', false)`);
  await db.exec(`
    insert into auth.users (id, email) values
      ('${U.alice}','alice@a.test'),('${U.bob}','bob@a.test'),('${U.carol}','carol@a.test'),('${U.dave}','dave@b.test'),('${U.eve}','eve@x.test'),('${U.bobby}','bobby@a.test');
    insert into organizations (id, name, multisig_ref, treasury_address, asset, threshold, created_by) values
      ('${ORG_A}','Org A','msA','vaultA','{"code":"USDC","id":"mint","decimals":6}',2,'${U.alice}'),
      ('${ORG_B}','Org B','msB','vaultB','{"code":"USDC","id":"mint","decimals":6}',2,'${U.dave}');
    insert into members (id, org_id, user_id, display_name, role, wallet, wallet_verified_at) values
      ('${M.alice}','${ORG_A}','${U.alice}','Alice','admin','walletA', now()),
      ('${M.bob}','${ORG_A}','${U.bob}','Bob','solicitante',null,null),
      ('${M.bobby}','${ORG_A}','${U.bobby}','Bobby','solicitante',null,null),
      ('${M.carol}','${ORG_A}','${U.carol}','Carol','lector',null,null),
      ('${M.dave}','${ORG_B}','${U.dave}','Dave','admin','walletD', now());
    insert into funds (id, org_id, name) values ('${FUND_A}','${ORG_A}','Fund A'),('${FUND_B}','${ORG_B}','Fund B');
    insert into incomes (id, org_id, fund_id, chain_signature, amount_units) values
      ('${INC_A}','${ORG_A}',null,'sigA','3000000000'),('${INC_B}','${ORG_B}',null,'sigB','500');
    insert into expenses (id, org_id, fund_id, requester_id, concept, amount_units, payout_address) values
      ('${EXP_BOB}','${ORG_A}','${FUND_A}','${M.bob}','Venue','1000000000','payoutBob'),
      ('${EXP_BOBBY}','${ORG_A}','${FUND_A}','${M.bobby}','Catering','5','payoutBobby'),
      ('${EXP_ALICE}','${ORG_A}','${FUND_A}','${M.alice}','Admin spend','7','payoutAlice'),
      ('${EXP_DAVE}','${ORG_B}','${FUND_B}','${M.dave}','B spend','9','payoutDave');
    insert into proposals (id, expense_id, chain_ref) values ('${PROP_A}','${EXP_BOB}','1'),('${PROP_B}','${EXP_DAVE}','1');
    insert into signatures (proposal_id, signer, signature) values ('${PROP_A}','s1','x'),('${PROP_B}','s2','y');
    insert into events (org_id, actor, type) values ('${ORG_A}','seed','seed'),('${ORG_B}','seed','seed');
    insert into storage.objects (bucket_id, name) values
      ('receipts','${ORG_A}/${EXP_BOB}/bob.pdf'),('receipts','${ORG_A}/${EXP_BOBBY}/bobby.pdf'),('receipts','${ORG_B}/${EXP_DAVE}/dave.pdf');
  `);
  await db.query(`select set_config('request.jwt.claim.role', '', false)`);
});
afterAll(async () => { await db.close(); });

const TABLES = ["organizations", "members", "funds", "incomes", "expenses", "proposals", "signatures", "events"] as const;
const expectDenied = (p: Promise<unknown>) => expect(p).rejects.toThrow();

describe("cross-organization isolation (mandatory)", () => {
  it("sanity: the seed really has rows in both organizations", async () => {
    for (const t of TABLES) expect(await count(t), t).toBeGreaterThanOrEqual(2);
  });

  it.each(TABLES)("a user of org B reads nothing of org A in %s", async (t) => {
    const rows = await as(as_(U.dave), async () => (await db.query<Record<string, unknown>>(`select * from ${t}`)).rows);
    expect(rows.length).toBeGreaterThan(0); // dave does see his own org's rows
    const org = (r: Record<string, unknown>) => r.org_id ?? r.id;
    for (const r of rows.filter((r) => "org_id" in r || t === "organizations")) expect(org(r)).toBe(ORG_B);
    if (t === "expenses") expect(rows.map((r) => r.id)).toEqual([EXP_DAVE]);
    if (t === "proposals") expect(rows.map((r) => r.id)).toEqual([PROP_B]);
    if (t === "signatures") expect(rows.map((r) => r.signer)).toEqual(["s2"]);
  });

  it.each(TABLES)("a user with no organization reads nothing in %s", async (t) => {
    const n = await as(as_(U.eve), async () => (await db.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n);
    expect(n).toBe(0);
  });

  it.each(TABLES)("an anonymous user cannot read %s", async (t) => {
    await as({ role: "anon" }, () => expectDenied(db.query(`select * from ${t}`)));
  });

  it("org B's admin cannot write into org A", async () => {
    await as(as_(U.dave), async () => {
      await expectDenied(db.query(`insert into funds (org_id, name) values ('${ORG_A}', 'x')`));
      await expectDenied(db.query(`insert into members (org_id, user_id, display_name, role, wallet) values ('${ORG_A}', '${U.dave}', 'D', 'admin', 'w')`));
      await expectDenied(db.query(`insert into events (org_id, type) values ('${ORG_A}', 'x')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_A}', '${FUND_A}', '${M.alice}', 'x', '1', 'p')`));
      for (const sql of [
        `update organizations set name = 'hacked' where id = '${ORG_A}' returning id`,
        `update funds set name = 'hacked' where id = '${FUND_A}' returning id`,
        `update incomes set fund_id = '${FUND_B}' where id = '${INC_A}' returning id`,
        `update expenses set concept = 'hacked' where id = '${EXP_BOB}' returning id`,
        `update proposals set chain_ref = '9' where id = '${PROP_A}' returning id`,
        `delete from members where org_id = '${ORG_A}' returning id`,
        `delete from funds where id = '${FUND_A}' returning id`,
      ]) {
        expect((await db.query(sql)).rows, sql).toHaveLength(0);
      }
    });
    expect(await count("members")).toBe(5);
  });

  it("an org A admin cannot assign an income to a fund of another org", async () => {
    await as(as_(U.alice), () => expectDenied(db.query(`update incomes set fund_id = '${FUND_B}' where id = '${INC_A}'`)));
  });
});

describe("roles", () => {
  it("lector reads the whole org but writes nothing", async () => {
    await as(as_(U.carol), async () => {
      expect((await db.query("select * from expenses")).rows).toHaveLength(3);
      expect((await db.query("select * from funds")).rows).toHaveLength(1);
      await expectDenied(db.query(`insert into funds (org_id, name) values ('${ORG_A}', 'x')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_A}', '${FUND_A}', '${M.carol}', 'x', '1', 'p')`));
      for (const sql of [
        `update funds set name = 'x' where id = '${FUND_A}' returning id`,
        `update incomes set fund_id = '${FUND_A}' where id = '${INC_A}' returning id`,
        `update expenses set concept = 'x' where id = '${EXP_BOB}' returning id`,
        `update proposals set chain_ref = '2' where id = '${PROP_A}' returning id`,
        `update members set role = 'admin' where id = '${M.carol}' returning id`,
      ]) expect((await db.query(sql)).rows, sql).toHaveLength(0);
    });
  });

  it("solicitante sees only their own expenses", async () => {
    const ids = await as(as_(U.bob), async () => (await db.query<{ id: string }>("select id from expenses")).rows.map((r) => r.id));
    expect(ids).toEqual([EXP_BOB]);
    const bobby = await as(as_(U.bobby), async () => (await db.query<{ id: string }>("select id from expenses")).rows.map((r) => r.id));
    expect(bobby).toEqual([EXP_BOBBY]);
  });

  it("solicitante sees only the proposals of their own expenses", async () => {
    expect(await as(as_(U.bob), async () => (await db.query("select * from proposals")).rows.length)).toBe(1);
    expect(await as(as_(U.bobby), async () => (await db.query("select * from proposals")).rows.length)).toBe(0);
  });

  it("solicitante creates their own expense, but only as 'solicitado' and only as themselves", async () => {
    await as(as_(U.bob), async () => {
      const ok = await db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_A}', '${FUND_A}', '${M.bob}', 'New', '10', 'p') returning id`);
      expect(ok.rows).toHaveLength(1);
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address, status) values ('${ORG_A}', '${FUND_A}', '${M.bob}', 'x', '10', 'p', 'aprobado')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_A}', '${FUND_A}', '${M.bobby}', 'x', '10', 'p')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_A}', '${FUND_B}', '${M.bob}', 'x', '10', 'p')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_A}', '${FUND_A}', '${M.bob}', 'x', '1.5', 'p')`));
    });
    await db.exec(`delete from expenses where concept = 'New'`);
  });

  it("solicitante edits their own pending expense but cannot change its status or touch others'", async () => {
    await as(as_(U.bob), async () => {
      expect((await db.query(`update expenses set concept = 'Venue v2' where id = '${EXP_BOB}' returning id`)).rows).toHaveLength(1);
      await expectDenied(db.query(`update expenses set status = 'aprobado' where id = '${EXP_BOB}'`));
      await expectDenied(db.query(`update expenses set requester_id = '${M.bobby}' where id = '${EXP_BOB}'`));
      expect((await db.query(`update expenses set concept = 'x' where id = '${EXP_BOBBY}' returning id`)).rows).toHaveLength(0);
      expect((await db.query(`update expenses set concept = 'x' where id = '${EXP_ALICE}' returning id`)).rows).toHaveLength(0);
      await expectDenied(db.query(`insert into funds (org_id, name) values ('${ORG_A}', 'x')`));
      await expectDenied(db.query(`insert into proposals (expense_id, chain_ref) values ('${EXP_BOBBY}', '5')`));
    });
  });

  it("admin creates funds and assigns incomes", async () => {
    await as(as_(U.alice), async () => {
      const f = await db.query<{ id: string }>(`insert into funds (org_id, name) values ('${ORG_A}', 'Event') returning id`);
      expect(f.rows).toHaveLength(1);
      const upd = await db.query<{ assigned_at: string | null }>(`update incomes set fund_id = '${FUND_A}', payer_label = 'Acme Sponsor' where id = '${INC_A}' returning assigned_at`);
      expect(upd.rows).toHaveLength(1);
      expect(upd.rows[0].assigned_at).not.toBeNull();
      expect((await db.query("select * from expenses")).rows).toHaveLength(3);
    });
    await db.exec(`update incomes set fund_id = null, assigned_at = null, payer_label = null where id = '${INC_A}'; delete from funds where name = 'Event'`);
  });

  it("admin cannot rewrite what the chain recorded in an income", async () => {
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`update incomes set amount_units = '1' where id = '${INC_A}'`));
      await expectDenied(db.query(`update incomes set chain_signature = 'forged' where id = '${INC_A}'`));
    });
  });

  it("the chain configuration of an organization is immutable for admins", async () => {
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`update organizations set multisig_ref = 'other' where id = '${ORG_A}'`));
      await expectDenied(db.query(`update organizations set treasury_address = 'other' where id = '${ORG_A}'`));
      await expectDenied(db.query(`update organizations set threshold = 1 where id = '${ORG_A}'`));
      expect((await db.query(`update organizations set name = 'Org A+', reserve_units = '100' where id = '${ORG_A}' returning id`)).rows).toHaveLength(1);
    });
    await db.exec(`update organizations set name = 'Org A', reserve_units = '0' where id = '${ORG_A}'`);
  });
});

describe("the receipt hash is computed by the server, never by the client", () => {
  const HASH = "b".repeat(64);
  it("a requester cannot write the hash, path or ai status of their own expense", async () => {
    await as(as_(U.bob), async () => {
      await expectDenied(db.query(`update expenses set receipt_sha256 = '${HASH}' where id = '${EXP_BOB}'`));
      await expectDenied(db.query(`update expenses set receipt_path = 'x/y/z.pdf' where id = '${EXP_BOB}'`));
      await expectDenied(db.query(`update expenses set ai_status = 'ok' where id = '${EXP_BOB}'`));
    });
    await as(as_(U.alice), () => expectDenied(db.query(`update expenses set receipt_sha256 = '${HASH}' where id = '${EXP_BOB}'`)));
  });
  it("a new request cannot be born with a hash or an already-read status", async () => {
    await as(as_(U.bob), async () => {
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address, receipt_sha256) values ('${ORG_A}', '${FUND_A}', '${M.bob}', 'x', '1', 'p', '${HASH}')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address, receipt_path) values ('${ORG_A}', '${FUND_A}', '${M.bob}', 'x', '1', 'p', 'a/b/c.pdf')`));
      await expectDenied(db.query(`insert into expenses (org_id, fund_id, requester_id, concept, amount_units, payout_address, ai_status) values ('${ORG_A}', '${FUND_A}', '${M.bob}', 'x', '1', 'p', 'ok')`));
    });
  });
  it("the server (service role) can record it, and the requester still edits the other fields", async () => {
    await asServer(() => db.exec(`update expenses set receipt_sha256 = '${HASH}', receipt_path = '${ORG_A}/${EXP_BOB}/r.pdf', ai_status = 'manual' where id = '${EXP_BOB}'`));
    expect((await db.query<{ receipt_sha256: string }>(`select receipt_sha256 from expenses where id = '${EXP_BOB}'`)).rows[0].receipt_sha256).toBe(HASH);
    await as(as_(U.bob), async () => {
      expect((await db.query(`update expenses set concept = 'Venue v3', category = 'venue' where id = '${EXP_BOB}' returning id`)).rows).toHaveLength(1);
    });
    await asServer(() => db.exec(`update expenses set receipt_sha256 = null, receipt_path = null, ai_status = 'pendiente', concept = 'Venue', category = null where id = '${EXP_BOB}'`));
  });
});

describe("'pagado' belongs to the server verifier", () => {
  it("no client role can mark an expense as paid, not even an admin", async () => {
    await as(as_(U.alice), () => expectDenied(db.query(`update expenses set status = 'pagado' where id = '${EXP_BOB}'`)));
    await as(as_(U.bob), () => expectDenied(db.query(`update expenses set status = 'pagado' where id = '${EXP_BOB}'`)));
    expect((await db.query<{ status: string }>(`select status from expenses where id = '${EXP_BOB}'`)).rows[0].status).toBe("solicitado");
  });
  it("the service role (server verifier) can, and paid is then final", async () => {
    await as({ role: "service_role" }, async () => {
      await db.query(`update expenses set status = 'pagado' where id = '${EXP_BOBBY}'`);
    });
    expect((await db.query<{ status: string }>(`select status from expenses where id = '${EXP_BOBBY}'`)).rows[0].status).toBe("pagado");
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`update expenses set status = 'solicitado' where id = '${EXP_BOBBY}'`));
      await expectDenied(db.query(`update expenses set concept = 'rewrite' where id = '${EXP_BOBBY}'`));
    });
  });
  it("an admin cannot write proposals or signatures at all: only the server does, after checking the chain", async () => {
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`insert into proposals (expense_id, chain_ref) values ('${EXP_ALICE}', '77')`));
      await expectDenied(db.query(`insert into signatures (proposal_id, signer, signature) values ('${PROP_A}', 's', 'x')`));
      for (const sql of [
        `update proposals set execute_signature = 'fake' where id = '${PROP_A}' returning id`,
        `update proposals set status = 'ejecutada' where id = '${PROP_A}' returning id`,
        `update proposals set verified_at = now() where id = '${PROP_A}' returning id`,
        `delete from proposals where id = '${PROP_A}' returning id`,
      ]) expect((await db.query(sql)).rows, sql).toHaveLength(0);
    });
    expect((await db.query<{ status: string; execute_signature: string | null }>(`select status, execute_signature from proposals where id = '${PROP_A}'`)).rows[0]).toEqual({ status: "activa", execute_signature: null });
  });
});

describe("expense status: a client can only decline; the server derives the rest from the chain", () => {
  const X = "50000000-0000-4000-8000-0000000000e1";
  const mk = (status = "solicitado") => asServer(() => db.exec(`insert into expenses (id, org_id, fund_id, requester_id, concept, amount_units, payout_address, status) values ('${X}','${ORG_A}','${FUND_A}','${M.bob}','tmp','5','p','${status}')`));
  const rm = () => asServer(() => db.exec(`delete from proposals where expense_id = '${X}'; delete from expenses where id = '${X}'`));
  const status = async () => (await db.query<{ status: string }>(`select status from expenses where id = '${X}'`)).rows[0].status;

  it("an admin can decline a pending request but cannot skip to proposed, approved or paid", async () => {
    await mk();
    await as(as_(U.alice), async () => {
      for (const to of ["propuesto", "aprobado", "pagado"]) await expectDenied(db.query(`update expenses set status = '${to}' where id = '${X}'`));
      expect((await db.query(`update expenses set status = 'rechazado' where id = '${X}' returning id`)).rows).toHaveLength(1);
    });
    expect(await status()).toBe("rechazado");
    await rm();
  });
  it("an admin cannot reject a request that is already proposed or approved (that is done on the chain)", async () => {
    for (const st of ["propuesto", "aprobado"]) {
      await mk(st);
      await as(as_(U.alice), () => expectDenied(db.query(`update expenses set status = 'rechazado' where id = '${X}'`)));
      await rm();
    }
  });

  it("register_proposal: one atomic step from pending to proposed, and one on-chain proposal cannot serve two requests", async () => {
    await mk();
    const reg = (chainRef: string, expense = X) => asServer(() => db.query(`select public.register_proposal('${expense}', '${chainRef}', '{"memo":"m"}'::jsonb, '${M.alice}')`));
    await reg("42");
    expect(await status()).toBe("propuesto");
    expect((await db.query(`select 1 from proposals where expense_id = '${X}' and chain_ref = '42' and status = 'activa'`)).rows).toHaveLength(1);
    await expectDenied(reg("43")); // not pending anymore
    await asServer(() => db.exec(`insert into expenses (id, org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('50000000-0000-4000-8000-0000000000e2','${ORG_A}','${FUND_A}','${M.bob}','tmp2','5','p')`));
    await expectDenied(reg("42", "50000000-0000-4000-8000-0000000000e2")); // same chain proposal, another request
    await asServer(() => db.exec(`delete from expenses where id = '50000000-0000-4000-8000-0000000000e2'`));
    await rm();
  });

  it("advance_expense only allows what the chain can cause, and only from the expected state", async () => {
    await mk("propuesto");
    await asServer(() => db.exec(`insert into proposals (expense_id, chain_ref) values ('${X}', '50')`));
    const adv = (from: string, to: string) => asServer(async () => (await db.query<{ ok: boolean }>(`select public.advance_expense('${X}', '${from}', '${to}') as ok`)).rows[0].ok);
    await expectDenied(adv("propuesto", "pagado"));
    await expectDenied(adv("solicitado", "propuesto"));
    expect(await adv("aprobado", "rechazado")).toBe(false); // wrong "from": nothing happens
    expect(await adv("propuesto", "aprobado")).toBe(true);
    expect(await status()).toBe("aprobado");
    expect((await db.query<{ status: string }>(`select status from proposals where expense_id = '${X}'`)).rows[0].status).toBe("aprobada");
    expect(await adv("propuesto", "aprobado")).toBe(false); // already advanced: idempotent
    await rm();
  });

  it("mark_expense_paid: only an approved expense, with its proposal, atomically; one signature pays one expense", async () => {
    const paid = (sig: string, expense = X) => asServer(() => db.query(`select public.mark_expense_paid('${expense}', '${sig}', now())`));
    await mk("propuesto");
    await asServer(() => db.exec(`insert into proposals (expense_id, chain_ref) values ('${X}', '51')`));
    await expectDenied(paid("sigPaid1")); // still only proposed
    await asServer(() => db.exec(`select public.advance_expense('${X}', 'propuesto', 'aprobado')`));
    await paid("sigPaid1");
    expect(await status()).toBe("pagado");
    expect((await db.query(`select 1 from proposals where expense_id = '${X}' and status = 'ejecutada' and execute_signature = 'sigPaid1' and verified_at is not null`)).rows).toHaveLength(1);
    await expectDenied(paid("sigPaid1")); // already paid
    // a second approved expense cannot reuse the same on-chain signature
    const Y = "50000000-0000-4000-8000-0000000000e3";
    await asServer(() => db.exec(`insert into expenses (id, org_id, fund_id, requester_id, concept, amount_units, payout_address, status) values ('${Y}','${ORG_A}','${FUND_A}','${M.bob}','tmp3','5','p','aprobado'); insert into proposals (expense_id, chain_ref) values ('${Y}', '52')`));
    await expectDenied(paid("sigPaid1", Y));
    expect((await db.query<{ status: string }>(`select status from expenses where id = '${Y}'`)).rows[0].status).toBe("aprobado"); // the failed call left nothing half done
    await asServer(() => db.exec(`delete from proposals where expense_id in ('${X}','${Y}'); delete from expenses where id in ('${X}','${Y}')`));
  });

  it("a signed-in user cannot call any of these functions", async () => {
    await mk("aprobado");
    await asServer(() => db.exec(`insert into proposals (expense_id, chain_ref) values ('${X}', '60')`));
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`select public.mark_expense_paid('${X}', 'fake', now())`));
      await expectDenied(db.query(`select public.advance_expense('${X}', 'aprobado', 'rechazado')`));
      await expectDenied(db.query(`select public.register_proposal('${X}', '61', null, '${M.alice}')`));
    });
    expect(await status()).toBe("aprobado");
    await rm();
  });
});

describe("who can publish a fund report", () => {
  const toggle = (uid: string, v: boolean) => as(as_(uid), async () => (await db.query(`update funds set public_report = ${v} where id = '${FUND_A}' returning id`)).rows.length);
  it("an admin can turn the public report on and off; nobody else can, and not in another organization", async () => {
    expect(await toggle(U.alice, true)).toBe(1);
    expect((await db.query<{ public_report: boolean }>(`select public_report from funds where id = '${FUND_A}'`)).rows[0].public_report).toBe(true);
    for (const uid of [U.bob, U.carol, U.dave, U.eve]) expect(await toggle(uid, false), uid).toBe(0);
    expect((await db.query<{ public_report: boolean }>(`select public_report from funds where id = '${FUND_A}'`)).rows[0].public_report).toBe(true);
    expect(await toggle(U.alice, false)).toBe(1);
  });
  it("a private fund is private by default", async () => {
    expect((await db.query<{ public_report: boolean }>(`select public_report from funds where id = '${FUND_A}'`)).rows[0].public_report).toBe(false);
  });
});

describe("purge_demo_organization: the only way to delete an organization, and only a demo one", () => {
  const purge = (org: string) => asServer(async () => (await db.query<{ ok: boolean }>(`select public.purge_demo_organization('${org}') as ok`)).rows[0].ok);
  const ORG_D = "10000000-0000-4000-8000-0000000000d0", ORG_D_FUND = "30000000-0000-4000-8000-0000000000d0", ORG_D_EXP = "50000000-0000-4000-8000-0000000000f0";

  it("removes a demo organization with its members, funds, incomes, requests, proposals and events", async () => {
    await asServer(() => db.exec(`
      insert into organizations (id, name, multisig_ref, treasury_address, asset, created_by) values ('${ORG_D}','Orbit Community (demo)','msDemo','vDemo','{"code":"USDC","id":"m","decimals":6}','${U.eve}');
      insert into members (id, org_id, user_id, display_name, role, wallet, wallet_verified_at) values ('20000000-0000-4000-8000-0000000000d0','${ORG_D}','${U.eve}','Admin (demo)','admin','wDemo', now());
      insert into funds (id, org_id, name) values ('${ORG_D_FUND}','${ORG_D}','Fund (demo)');
      insert into incomes (org_id, fund_id, chain_signature, amount_units) values ('${ORG_D}','${ORG_D_FUND}','sigDemo','5');
      insert into expenses (id, org_id, fund_id, requester_id, concept, amount_units, payout_address) values ('${ORG_D_EXP}','${ORG_D}','${ORG_D_FUND}','20000000-0000-4000-8000-0000000000d0','c','5','p');
      insert into proposals (expense_id, chain_ref) values ('${ORG_D_EXP}','1');
      insert into events (org_id, type) values ('${ORG_D}','x');`));
    expect(await purge(ORG_D)).toBe(true);
    for (const t of ["organizations", "members", "funds", "incomes", "expenses", "events"]) {
      expect((await db.query<{ n: number }>(`select count(*)::int as n from ${t} where ${t === "organizations" ? "id" : "org_id"} = '${ORG_D}'`)).rows[0].n, t).toBe(0);
    }
    expect((await db.query<{ n: number }>(`select count(*)::int as n from proposals where expense_id = '${ORG_D_EXP}'`)).rows[0].n).toBe(0);
    expect(await purge(ORG_D)).toBe(false); // already gone: nothing happens
  });
  it("REFUSES a real organization, and leaves everything of it intact", async () => {
    await expectDenied(purge(ORG_A));
    expect((await db.query<{ n: number }>(`select count(*)::int as n from organizations where id = '${ORG_A}'`)).rows[0].n).toBe(1);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from events where org_id = '${ORG_A}'`)).rows[0].n).toBeGreaterThan(0);
  });
  it("a signed-in user cannot call it, and a real organization still cannot be deleted by anyone", async () => {
    await as(as_(U.alice), () => expectDenied(db.query(`select public.purge_demo_organization('${ORG_A}')`)));
    await asServer(() => expectDenied(db.query(`delete from organizations where id = '${ORG_A}'`))); // its events block the cascade
    await asServer(() => expectDenied(db.query(`delete from events where org_id = '${ORG_A}'`)));
  });
});

describe("events are append-only", () => {
  it("members insert and read events of their own org", async () => {
    await as(as_(U.bob), async () => {
      expect((await db.query(`insert into events (org_id, actor, type) values ('${ORG_A}', 'bob', 'expense.created') returning id`)).rows).toHaveLength(1);
      expect((await db.query("select * from events")).rows.every((r) => (r as { org_id: string }).org_id === ORG_A)).toBe(true);
    });
  });
  it("members cannot update or delete events: RLS leaves 0 rows to touch", async () => {
    await as(as_(U.alice), async () => {
      expect((await db.query(`update events set type = 'x' returning id`)).rows).toHaveLength(0);
      expect((await db.query(`delete from events returning id`)).rows).toHaveLength(0);
    });
  });
  it("not even the service role can update or delete events: the trigger raises", async () => {
    await as({ role: "service_role" }, async () => {
      await expectDenied(db.query(`update events set type = 'x'`));
      await expectDenied(db.query(`delete from events`));
    });
    expect((await db.query<{ n: number }>(`select count(*)::int as n from events where type = 'x'`)).rows[0].n).toBe(0);
  });
});

const asServer = <T,>(fn: () => Promise<T>) => as({ role: "service_role" }, fn);
const ASSET = `'{"code":"USDC","id":"m","decimals":6}'::jsonb`;

describe("create_organization() and claim_admin() are server-only", () => {
  const create = (uid: string, multisig = "msC") =>
    asServer(async () => (await db.query<{ id: string }>(
      `select public.create_organization('${uid}','Org C','solana','${multisig}','vaultC',${ASSET},2,'Zed','walletZ') as id`,
    )).rows[0].id);

  it("the server creates the org and its first admin, with a proven wallet; only the creator can read it", async () => {
    const id = await create(U.eve);
    const seen = await as(as_(U.eve), async () => ({
      org: (await db.query<{ created_by: string }>(`select created_by from organizations where id = '${id}'`)).rows,
      me: (await db.query<{ role: string; wallet: string; verified: boolean }>(`select role, wallet, wallet_verified_at is not null as verified from members where org_id = '${id}'`)).rows,
      events: (await db.query(`select * from events where org_id = '${id}'`)).rows,
    }));
    expect(seen.org).toEqual([{ created_by: U.eve }]);
    expect(seen.me).toEqual([{ role: "admin", wallet: "walletZ", verified: true }]);
    expect(seen.events).toHaveLength(1);
    expect(await as(as_(U.dave), async () => (await db.query(`select * from organizations where id = '${id}'`)).rows.length)).toBe(0);
  });

  it("a signed-in user CANNOT call these functions directly, so nobody can skip the chain and signature checks", async () => {
    await as(as_(U.eve), async () => {
      await expectDenied(db.query(`select public.create_organization('${U.eve}','x','solana','msX','v',${ASSET},2,'E','w')`));
      await expectDenied(db.query(`select public.claim_admin('${U.eve}','${ORG_A}','E','w')`));
      await expectDenied(db.query(`select * from public.issue_wallet_nonce('${U.eve}','w','p')`));
      await expectDenied(db.query(`select * from public.consume_wallet_nonce('${U.eve}','w','n','p')`));
    });
    await as({ role: "anon" }, async () => {
      await expectDenied(db.query(`select public.create_organization('${U.eve}','x','solana','msX','v',${ASSET},2,'E','w')`));
    });
  });

  it("clients cannot insert organizations or their first member directly", async () => {
    await as(as_(U.eve), async () => {
      await expectDenied(db.query(`insert into organizations (name, multisig_ref, treasury_address, asset, created_by) values ('x','m','v','{}', '${U.eve}')`));
    });
  });

  it("one multisig cannot back two organizations", async () => {
    await expectDenied(create(U.eve, "msA"));
  });

  it("an admin always has a wallet whose ownership was proven", async () => {
    await expectDenied(db.query(`insert into members (org_id, user_id, display_name, role) values ('${ORG_B}', '${U.carol}', 'x', 'admin')`));
    await expectDenied(db.query(`insert into members (org_id, user_id, display_name, role, wallet) values ('${ORG_B}', '${U.carol}', 'x', 'admin', 'w')`));
  });

  it("claim_admin upgrades an existing member and records the proof time", async () => {
    await asServer(() => db.query(`select public.claim_admin('${U.carol}','${ORG_A}','Carol','walletCarol')`));
    const row = (await db.query<{ role: string; wallet: string; v: boolean }>(`select role, wallet, wallet_verified_at is not null as v from members where id = '${M.carol}'`)).rows[0];
    expect(row).toEqual({ role: "admin", wallet: "walletCarol", v: true });
    await asServer(() => db.exec(`update members set role = 'lector', wallet = null, wallet_verified_at = null where id = '${M.carol}'`));
  });

  it("claim_admin inserts a new admin for a user that is not a member yet, and a wallet maps to one member only", async () => {
    await asServer(() => db.query(`select public.claim_admin('${U.eve}','${ORG_B}','Eve','walletEve')`));
    expect((await db.query(`select 1 from members where org_id = '${ORG_B}' and user_id = '${U.eve}' and role = 'admin'`)).rows).toHaveLength(1);
    await expectDenied(asServer(() => db.query(`select public.claim_admin('${U.alice}','${ORG_B}','Alice','walletEve')`)));
    await asServer(() => db.exec(`delete from members where org_id = '${ORG_B}' and user_id = '${U.eve}'`));
  });
});

describe("admins cannot mint or edit admins from the client", () => {
  it("an admin cannot insert an admin, promote a member, edit an admin or remove one", async () => {
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`insert into members (org_id, user_id, display_name, role, wallet, wallet_verified_at) values ('${ORG_A}', '${U.eve}', 'E', 'admin', 'w', now())`));
      await expectDenied(db.query(`insert into members (org_id, user_id, display_name, role, wallet) values ('${ORG_A}', '${U.eve}', 'E', 'admin', 'w')`));
      await expectDenied(db.query(`update members set role = 'admin' where id = '${M.bob}'`));
      expect((await db.query(`update members set display_name = 'Alice 2' where id = '${M.alice}' returning id`)).rows).toHaveLength(0);
      expect((await db.query(`delete from members where id = '${M.alice}' returning id`)).rows).toHaveLength(0);
    });
  });
  it("an admin manages non-admin members, but cannot fake a wallet proof", async () => {
    await as(as_(U.alice), async () => {
      expect((await db.query(`insert into members (org_id, user_id, display_name, role) values ('${ORG_A}', '${U.eve}', 'Eve', 'lector') returning id`)).rows).toHaveLength(1);
      await expectDenied(db.query(`update members set wallet_verified_at = now() where user_id = '${U.eve}' and org_id = '${ORG_A}'`));
      expect((await db.query(`delete from members where user_id = '${U.eve}' and org_id = '${ORG_A}' returning id`)).rows).toHaveLength(1);
    });
  });
});

describe("wallet nonces (one use, short expiry, bound to user + wallet + purpose)", () => {
  const issue = (uid: string, wallet = "walletX", purpose = "register-organization", ttl?: number) =>
    asServer(async () => (await db.query<{ nonce: string; issued_at: string; expires_at: string }>(
      `select * from public.issue_wallet_nonce('${uid}','${wallet}','${purpose}'${ttl !== undefined ? `, ${ttl}` : ""})`,
    )).rows[0]);
  const consume = (uid: string, wallet: string, nonce: string, purpose = "register-organization") =>
    asServer(async () => (await db.query(`select * from public.consume_wallet_nonce('${uid}','${wallet}','${nonce}','${purpose}')`)).rows);

  it("issues an unguessable nonce that expires in minutes, not hours", async () => {
    const a = await issue(U.eve);
    const b = await issue(U.eve);
    expect(a.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(a.nonce).not.toBe(b.nonce);
    const ttl = (new Date(a.expires_at).getTime() - new Date(a.issued_at).getTime()) / 1000;
    expect(ttl).toBe(300);
  });
  it("a valid nonce is accepted ONCE; reusing it fails", async () => {
    const { nonce } = await issue(U.eve);
    expect(await consume(U.eve, "walletX", nonce)).toHaveLength(1);
    expect(await consume(U.eve, "walletX", nonce)).toHaveLength(0);
  });
  it("two concurrent uses of the same nonce: exactly one wins", async () => {
    const { nonce } = await issue(U.eve);
    const results = await Promise.all([consume(U.eve, "walletX", nonce), consume(U.eve, "walletX", nonce), consume(U.eve, "walletX", nonce)]);
    expect(results.filter((r) => r.length === 1)).toHaveLength(1);
  });
  it("an expired nonce fails", async () => {
    const { nonce } = await issue(U.eve);
    await db.exec(`update wallet_nonces set expires_at = now() - interval '1 second' where nonce = '${nonce}'`);
    expect(await consume(U.eve, "walletX", nonce)).toHaveLength(0);
  });
  it("a nonce is useless for another user, another wallet, another purpose, or when invented", async () => {
    const { nonce } = await issue(U.eve);
    expect(await consume(U.dave, "walletX", nonce)).toHaveLength(0);
    expect(await consume(U.eve, "walletOther", nonce)).toHaveLength(0);
    expect(await consume(U.eve, "walletX", nonce, "claim-admin")).toHaveLength(0);
    expect(await consume(U.eve, "walletX", "0".repeat(64))).toHaveLength(0);
    expect(await consume(U.eve, "walletX", nonce)).toHaveLength(1); // still valid for the right caller
  });
  it("limits pending challenges per user", async () => {
    for (let i = 0; i < 25; i++) await db.exec(`delete from wallet_nonces where user_id = '${U.bobby}'`);
    for (let i = 0; i < 20; i++) await issue(U.bobby);
    await expectDenied(issue(U.bobby));
    await db.exec(`delete from wallet_nonces where user_id = '${U.bobby}'`);
  });
  it("clients cannot read or write the nonce table", async () => {
    for (const sql of [`select * from wallet_nonces`, `insert into wallet_nonces (nonce, user_id, wallet, purpose, expires_at) values ('n','${U.eve}','w','p', now())`, `update wallet_nonces set consumed_at = null`]) {
      await as(as_(U.eve), () => expectDenied(db.query(sql)));
      await as({ role: "anon" }, () => expectDenied(db.query(sql)));
    }
  });
});

describe("incomes: the sync cannot be duplicated and chain facts are frozen", () => {
  it("the same signature cannot be stored twice for an org, and ON CONFLICT DO NOTHING makes the sync idempotent", async () => {
    await asServer(async () => {
      await db.query(`insert into incomes (org_id, chain_signature, amount_units, block_time) values ('${ORG_A}','sigDup','10', now())`);
      await expectDenied(db.query(`insert into incomes (org_id, chain_signature, amount_units) values ('${ORG_A}','sigDup','10')`));
      const again = await db.query(`insert into incomes (org_id, chain_signature, amount_units) values ('${ORG_A}','sigDup','10') on conflict (org_id, chain_signature) do nothing returning id`);
      expect(again.rows).toHaveLength(0);
      await db.query(`insert into incomes (org_id, chain_signature, amount_units) values ('${ORG_B}','sigDup','10')`); // same signature, other org is fine
    });
    expect((await db.query<{ n: number }>(`select count(*)::int as n from incomes where chain_signature = 'sigDup'`)).rows[0].n).toBe(2);
    await db.exec(`delete from incomes where chain_signature = 'sigDup'`);
  });
  it("an admin assigns an income with a payer label but cannot move its block time or amount", async () => {
    await as(as_(U.alice), async () => {
      const r = await db.query<{ payer_label: string; assigned_at: string | null }>(`update incomes set fund_id = '${FUND_A}', payer_label = 'Acme Sponsor' where id = '${INC_A}' returning payer_label, assigned_at`);
      expect(r.rows[0].payer_label).toBe("Acme Sponsor");
      expect(r.rows[0].assigned_at).not.toBeNull();
      await expectDenied(db.query(`update incomes set block_time = now() where id = '${INC_A}'`));
    });
    await asServer(() => db.exec(`update incomes set fund_id = null, assigned_at = null, payer_label = null where id = '${INC_A}'`));
  });
});

describe("receipts bucket (private, org_id/expense_id/file)", () => {
  const list = (uid: string) => as(as_(uid), async () => (await db.query<{ name: string }>(`select name from storage.objects where bucket_id = 'receipts' order by name`)).rows.map((r) => r.name));
  it("the bucket is private, capped at 5 MB and limited to JPG, PNG and PDF", async () => {
    const b = (await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'receipts'`)).rows[0];
    expect(b.public).toBe(false);
    expect(Number(b.file_size_limit)).toBe(5 * 1024 * 1024);
    expect([...b.allowed_mime_types].sort()).toEqual(["application/pdf", "image/jpeg", "image/png"]);
  });
  it("a solicitante reads only their own receipts", async () => {
    expect(await list(U.bob)).toEqual([`${ORG_A}/${EXP_BOB}/bob.pdf`]);
  });
  it("admin and lector read every receipt of their org and nothing else", async () => {
    const expected = [`${ORG_A}/${EXP_BOBBY}/bobby.pdf`, `${ORG_A}/${EXP_BOB}/bob.pdf`].sort();
    expect(await list(U.alice)).toEqual(expected);
    expect(await list(U.carol)).toEqual(expected);
  });
  it("other orgs and outsiders read none of org A's receipts", async () => {
    expect(await list(U.dave)).toEqual([`${ORG_B}/${EXP_DAVE}/dave.pdf`]);
    expect(await list(U.eve)).toEqual([]);
    await as({ role: "anon" }, () => expectDenied(db.query(`select * from storage.objects`)));
  });
  it("uploads only for your own expense (or any, for an admin); lector and outsiders cannot", async () => {
    const ins = (uid: string, p: string) => as(as_(uid), () => db.query(`insert into storage.objects (bucket_id, name) values ('receipts', '${p}')`));
    await ins(U.bob, `${ORG_A}/${EXP_BOB}/second.png`);
    await expectDenied(ins(U.bob, `${ORG_A}/${EXP_BOBBY}/x.png`));
    await expectDenied(ins(U.bob, `${ORG_B}/${EXP_DAVE}/x.png`));
    await expectDenied(ins(U.carol, `${ORG_A}/${EXP_BOB}/x.png`));
    await expectDenied(ins(U.dave, `${ORG_A}/${EXP_BOB}/x.png`));
    await expectDenied(ins(U.bob, `not-a-valid-path.png`));
    await expectDenied(ins(U.bob, `${ORG_A}/${EXP_BOB}/x.png`.replace(ORG_A, ORG_B)));
    await ins(U.alice, `${ORG_A}/${EXP_BOB}/by-admin.png`);
  });
  it("a receipt cannot be attached to an expense that is no longer pending or already has one", async () => {
    const T1 = "50000000-0000-4000-8000-0000000000c1", T2 = "50000000-0000-4000-8000-0000000000c2", T3 = "50000000-0000-4000-8000-0000000000c3";
    const ins = (uid: string, p: string) => as(as_(uid), () => db.query(`insert into storage.objects (bucket_id, name) values ('receipts', '${p}')`));
    await asServer(() => db.exec(`
      insert into expenses (id, org_id, fund_id, requester_id, concept, amount_units, payout_address, status) values
        ('${T1}','${ORG_A}','${FUND_A}','${M.bob}','tmp pending','1','p','solicitado'),
        ('${T2}','${ORG_A}','${FUND_A}','${M.bob}','tmp rejected','1','p','rechazado'),
        ('${T3}','${ORG_A}','${FUND_A}','${M.bob}','tmp with receipt','1','p','solicitado');
      update expenses set receipt_sha256 = '${"c".repeat(64)}', receipt_path = 'x', ai_status = 'manual' where id = '${T3}';`));
    await ins(U.bob, `${ORG_A}/${T1}/ok.png`);                       // pending and without receipt: allowed
    await expectDenied(ins(U.bob, `${ORG_A}/${T2}/late.png`));       // rejected: no
    await expectDenied(ins(U.bob, `${ORG_A}/${T3}/again.png`));      // already has a receipt: no
    await expectDenied(ins(U.alice, `${ORG_A}/${T2}/late.png`));     // not even an admin
    await asServer(() => db.exec(`delete from expenses where id in ('${T1}','${T2}','${T3}')`));
    await db.exec(`delete from storage.objects where name like '${ORG_A}/${T1}/%'`);
  });
  it("nobody can overwrite or delete receipts through the API", async () => {
    await as(as_(U.alice), async () => {
      expect((await db.query(`update storage.objects set name = 'x' returning id`)).rows).toHaveLength(0);
      expect((await db.query(`delete from storage.objects returning id`)).rows).toHaveLength(0);
    });
  });
});

describe("pending_invites (migrations 0003 + 0004)", () => {
  const FRANK = "00000000-0000-4000-8000-0000005a0001"; // confirmed email, invited as lector
  const GINA = "00000000-0000-4000-8000-0000005a0002";  // email NOT confirmed, invited as solicitante
  const server = { role: "service_role" as const };
  // Only the server writes invitations.
  const serverInvite = (org: string, email: string, role: string, by: string) =>
    as(server, () => db.query(`insert into pending_invites (org_id, email, role, invited_by) values ($1,$2,$3,$4)`, [org, email, role, by]));
  const accept = async (uid: string) => (await as(server, () => db.query<{ n: number }>(`select accept_invites_for_user('${uid}') as n`))).rows[0].n;
  const memberOf = async (uid: string, org: string) => (await db.query<{ role: string; display_name: string }>(`select role, display_name from members where user_id = $1 and org_id = $2`, [uid, org])).rows[0];
  const withEmail = async <T,>(uid: string, email: string, fn: () => Promise<T>) =>
    as(as_(uid), async () => { await db.query(`select set_config('request.jwt.claim.email', $1, false)`, [email]); try { return await fn(); } finally { await db.query(`select set_config('request.jwt.claim.email', '', false)`); } });
  const events = async (type: string) => (await db.query<{ n: number }>(`select count(*)::int as n from events where type = $1`, [type])).rows[0].n;

  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${FRANK}','frank@x.test', now()), ('${GINA}','gina@x.test', null);`);
    await serverInvite(ORG_A, "frank@x.test", "lector", U.alice);
    await serverInvite(ORG_A, "gina@x.test", "solicitante", U.alice);
    await serverInvite(ORG_B, "zed@x.test", "lector", U.dave);
  });

  it("the database user of an admin cannot write invitations directly: inserts, updates and deletes are all refused", async () => {
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`insert into pending_invites (org_id, email, role, invited_by) values ('${ORG_A}','direct@x.test','lector','${U.alice}')`));
      await expectDenied(db.query(`update pending_invites set role = 'lector' where org_id = '${ORG_A}'`));
      await expectDenied(db.query(`delete from pending_invites where org_id = '${ORG_A}'`));
    });
    await as({ role: "anon" }, () => expectDenied(db.query(`select * from pending_invites`)));
    expect(await as(server, () => count("pending_invites"))).toBe(3);
  });
  it("SELECT stays isolated by organization: admins read only their own org's invitations", async () => {
    await as(as_(U.alice), async () => {
      expect((await db.query(`select 1 from pending_invites where org_id = '${ORG_A}'`)).rows).toHaveLength(2);
      expect((await db.query(`select 1 from pending_invites where org_id = '${ORG_B}'`)).rows).toHaveLength(0);
    });
    await as(as_(U.dave), async () => {
      expect((await db.query(`select 1 from pending_invites where org_id = '${ORG_A}'`)).rows).toHaveLength(0);
      expect((await db.query(`select 1 from pending_invites where org_id = '${ORG_B}'`)).rows).toHaveLength(1);
    });
  });
  it("solicitantes, lectores and strangers read nothing", async () => {
    for (const uid of [U.bob, U.carol, U.eve]) await as(as_(uid), async () => expect((await db.query(`select 1 from pending_invites`)).rows).toHaveLength(0));
  });
  it("the table itself refuses role admin, upper-case or malformed emails (even for the server)", async () => {
    await expectDenied(serverInvite(ORG_A, "root@x.test", "admin", U.alice));
    await expectDenied(serverInvite(ORG_A, "Upper@X.test", "lector", U.alice));
    await expectDenied(serverInvite(ORG_A, "not-an-email", "lector", U.alice));
  });
  it("the approval path is gone: approve_invite and invite_account_status no longer exist", async () => {
    await as(server, async () => {
      await expectDenied(db.query(`select approve_invite('${U.bob}', '${U.alice}')`));
      await expectDenied(db.query(`select * from invite_account_status(array['a@b.co'])`));
    });
  });
  it("an email without an invitation gets no membership", async () => {
    const before = await as(server, () => count("members"));
    expect(await accept(U.eve)).toBe(0);
    expect(await as(server, () => count("members"))).toBe(before);
  });
  it("an account whose email is NOT confirmed does not join on its own", async () => {
    expect(await accept(GINA)).toBe(0);
    expect(await memberOf(GINA, ORG_A)).toBeUndefined();
    expect(await withEmail(GINA, "gina@x.test", async () => (await db.query<{ p: boolean }>(`select has_pending_invite() as p`)).rows[0].p)).toBe(true);
    expect(await withEmail(U.eve, "eve@x.test", async () => (await db.query<{ p: boolean }>(`select has_pending_invite() as p`)).rows[0].p)).toBe(false);
  });
  it("a confirmed invitee becomes a member with the invited role, never admin, with a neutral display name; the invite is gone", async () => {
    expect(await accept(FRANK)).toBe(1);
    expect(await memberOf(FRANK, ORG_A)).toEqual({ role: "lector", display_name: "Member" });
    expect(await as(server, () => db.query(`select 1 from pending_invites where email = 'frank@x.test'`)).then((r) => r.rows)).toHaveLength(0);
    expect(await accept(FRANK)).toBe(0); // idempotent
  });
  it("two calls at the same time accept an invitation once: one membership, one event, one counted", async () => {
    const CARL = "00000000-0000-4000-8000-00000000f003";
    await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${CARL}','carl@x.test', now())`);
    await serverInvite(ORG_A, "carl@x.test", "solicitante", U.alice);
    const before = await events("invite.accepted");
    const results = await Promise.all([accept(CARL), accept(CARL), accept(CARL)]);
    expect(results.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await events("invite.accepted")).toBe(before + 1);
    expect((await db.query(`select 1 from members where user_id = '${CARL}'`)).rows).toHaveLength(1);
  });
  it("an invite does not change the role of someone who is already a member", async () => {
    await serverInvite(ORG_A, "bob@a.test", "lector", U.alice);
    await accept(U.bob);
    expect((await memberOf(U.bob, ORG_A))?.role).toBe("solicitante");
    expect(await as(server, () => db.query(`select 1 from pending_invites where email = 'bob@a.test'`)).then((r) => r.rows)).toHaveLength(0);
  });
  it("email_is_member answers for one org only and is server-only", async () => {
    const q = (org: string, email: string) => as(server, async () => (await db.query<{ m: boolean }>(`select email_is_member('${org}', '${email}') as m`)).rows[0].m);
    expect(await q(ORG_A, "BOB@a.test")).toBe(true);
    expect(await q(ORG_B, "bob@a.test")).toBe(false);   // a member of another org does not count
    expect(await q(ORG_A, "nobody@x.test")).toBe(false); // no account: same answer as "an account that is not a member"
    expect(await q(ORG_A, "eve@x.test")).toBe(false);   // has an account, is not a member: same answer
    await as(as_(U.alice), () => expectDenied(db.query(`select email_is_member('${ORG_A}', 'bob@a.test')`)));
  });
  it("nobody can accept from the client: the function is service-role only", async () => {
    await as(as_(U.eve), () => expectDenied(db.query(`select accept_invites_for_user('${U.eve}')`)));
  });
  it("0004 can be applied twice (idempotent)", async () => {
    await db.exec(fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0004_invites_server_only.sql"), "utf8"));
  });
});

describe("admins added later by email (0005)", () => {
  const server = { role: "service_role" as const };
  const ZED = "00000000-0000-4000-8000-0000007e0001";
  const insertInvite = (org: string, email: string, by: string) =>
    db.query(`insert into admin_invites (org_id, email, invited_by) values ('${org}', '${email}', '${by}')`);

  it("organizations declare 2 of 3 by default and only the service role can change it", async () => {
    const row = (await db.query<{ declared_threshold: number; declared_members: number }>(`select declared_threshold, declared_members from organizations where id = '${ORG_A}'`)).rows[0];
    expect(row).toEqual({ declared_threshold: 2, declared_members: 3 });
    await as(as_(U.alice), () => expectDenied(db.query(`update organizations set declared_threshold = 1, declared_members = 1 where id = '${ORG_A}'`)));
    await as(server, () => db.query(`update organizations set declared_threshold = 2, declared_members = 3 where id = '${ORG_A}'`));
    await as(server, () => expectDenied(db.query(`update organizations set declared_threshold = 3, declared_members = 2 where id = '${ORG_A}'`)));
  });
  it("admin_invites: admins of the org read them, nobody writes from the client, other orgs see nothing", async () => {
    await as(server, () => insertInvite(ORG_A, "later@x.test", U.alice));
    expect(await as(as_(U.alice), async () => (await db.query(`select 1 from admin_invites`)).rows.length)).toBe(1);
    expect(await as(as_(U.dave), async () => (await db.query(`select 1 from admin_invites`)).rows.length)).toBe(0);
    expect(await as(as_(U.bob), async () => (await db.query(`select 1 from admin_invites`)).rows.length)).toBe(0);
    await as(as_(U.alice), () => expectDenied(insertInvite(ORG_A, "mine@x.test", U.alice)));
    await as(as_(U.alice), () => expectDenied(db.query(`delete from admin_invites`)));
    await as(as_(U.alice), () => expectDenied(db.query(`update admin_invites set wallet = 'w'`)));
  });
  it("activate_invited_admin is service-only and needs both a confirmed email and an invitation", async () => {
    await db.query(`insert into auth.users (id, email) values ('${ZED}', 'later@x.test')`);
    await as(as_(ZED), () => expectDenied(db.query(`select activate_invited_admin('${ZED}', '${ORG_A}', 'walletZ', 'Zed')`)));
    // another email, no invitation
    await as(server, () => expectDenied(db.query(`select activate_invited_admin('${U.eve}', '${ORG_A}', 'walletE', 'Eve')`)));
    await as(server, () => db.query(`select activate_invited_admin('${ZED}', '${ORG_A}', 'walletZ', 'Zed')`));
    const m = (await db.query<{ role: string; wallet: string }>(`select role, wallet from members where user_id = '${ZED}' and org_id = '${ORG_A}'`)).rows[0];
    expect(m).toEqual({ role: "admin", wallet: "walletZ" });
    // an invitation of org A does not make anyone an admin of org B
    await as(server, () => expectDenied(db.query(`select activate_invited_admin('${ZED}', '${ORG_B}', 'walletZ', 'Zed')`)));
  });
  it("an unconfirmed email cannot be activated", async () => {
    const U2 = "00000000-0000-4000-8000-0000007e0002";
    await db.query(`insert into auth.users (id, email, email_confirmed_at) values ('${U2}', 'unc@x.test', null)`);
    await as(server, () => insertInvite(ORG_A, "unc@x.test", U.alice));
    await as(server, () => expectDenied(db.query(`select activate_invited_admin('${U2}', '${ORG_A}', 'walletU', 'U')`)));
  });
  it("0005 can be applied twice (idempotent)", async () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0005_org_admins_later.sql"), "utf8");
    await db.exec(sql);
    await db.exec(sql);
  });
});

describe("passkeys (0006)", () => {
  const server = { role: "service_role" as const };
  const insertKey = (user: string, cred: string) => db.query(`insert into user_passkeys (user_id, credential_id, public_key) values ('${user}', '${cred}', 'pk')`);
  it("the owner reads and deletes their own passkeys; nobody else sees them; nobody writes from the client", async () => {
    await as(server, () => insertKey(U.alice, "cred-alice"));
    await as(server, () => insertKey(U.bob, "cred-bob"));
    expect(await as(as_(U.alice), async () => (await db.query<{ credential_id: string }>(`select credential_id from user_passkeys`)).rows.map((r) => r.credential_id))).toEqual(["cred-alice"]);
    expect(await as(as_(U.eve), async () => (await db.query(`select 1 from user_passkeys`)).rows.length)).toBe(0);
    await as(as_(U.alice), () => expectDenied(insertKey(U.alice, "forged")));
    await as(as_(U.alice), () => expectDenied(db.query(`update user_passkeys set counter = 99`)));
    await as(as_(U.alice), () => db.query(`delete from user_passkeys where credential_id = 'cred-bob'`)); // not hers: deletes nothing
    expect((await db.query(`select 1 from user_passkeys where credential_id = 'cred-bob'`)).rows.length).toBe(1);
    await as(as_(U.alice), () => db.query(`delete from user_passkeys where credential_id = 'cred-alice'`));
    expect((await db.query(`select 1 from user_passkeys where credential_id = 'cred-alice'`)).rows.length).toBe(0);
    await as({ role: "anon" }, () => expectDenied(db.query(`select 1 from user_passkeys`)));
  });
  it("challenges are server only and are consumed exactly once, with purpose, expiry and owner checks", async () => {
    await as(as_(U.alice), () => expectDenied(db.query(`select 1 from webauthn_challenges`)));
    await as(server, async () => {
      await db.query(`insert into webauthn_challenges (challenge, purpose, expires_at) values ('c-login', 'login', now() + interval '5 minutes')`);
      await db.query(`insert into webauthn_challenges (challenge, purpose, user_id, expires_at) values ('c-reg', 'register', '${U.alice}', now() + interval '5 minutes')`);
      await db.query(`insert into webauthn_challenges (challenge, purpose, expires_at) values ('c-old', 'login', now() - interval '1 second')`);
    });
    const use = (c: string, p: string, u: string | null = null) => as(server, async () => (await db.query<{ ok: boolean }>(`select consume_webauthn_challenge('${c}', '${p}', ${u ? `'${u}'` : "null"}) as ok`)).rows[0].ok);
    expect(await use("c-login", "login")).toBe(true);
    expect(await use("c-login", "login")).toBe(false);          // replay
    expect(await use("c-old", "login")).toBe(false);            // expired
    expect(await use("c-reg", "login")).toBe(false);            // wrong purpose (and not consumed)
    expect(await use("c-reg", "register", U.bob)).toBe(false);  // someone else's registration challenge
    expect(await use("c-reg", "register", U.alice)).toBe(true);
    expect(await use("c-reg", "register", U.alice)).toBe(false);
    await as(as_(U.alice), () => expectDenied(db.query(`select consume_webauthn_challenge('x', 'login')`)));
  });
  it("0007: passkey_sessions and rate_limits are server-only (service role), closed to anon and signed-in users", async () => {
    const sid = "70000000-0000-4000-8000-000000000001";
    await as({ role: "service_role" }, async () => { await db.query(`select record_passkey_session('${sid}', '${U.alice}')`); await db.query(`select record_passkey_session('${sid}', '${U.alice}')`); }); // twice: no error
    expect(await as({ role: "service_role" }, async () => (await db.query(`select 1 from passkey_sessions where session_id = '${sid}'`)).rows.length)).toBe(1);
    for (const who of [as_(U.alice), { role: "anon" as const }]) {
      await as(who, () => expectDenied(db.query(`select 1 from passkey_sessions`)));
      await as(who, () => expectDenied(db.query(`insert into passkey_sessions (session_id, user_id) values (gen_random_uuid(), '${U.alice}')`)));
      await as(who, () => expectDenied(db.query(`select record_passkey_session(gen_random_uuid(), '${U.alice}')`)));
      await as(who, () => expectDenied(db.query(`select 1 from rate_limits`)));
      await as(who, () => expectDenied(db.query(`select take_rate_limit('k', 5, 60)`)));
    }
    await as({ role: "service_role" }, () => db.query(`delete from passkey_sessions where session_id = '${sid}'`));
    expect(await as({ role: "service_role" }, async () => (await db.query(`select 1 from passkey_sessions`)).rows.length)).toBe(0);
  });
  it("0007: take_rate_limit allows exactly the limit per key and window, counts keys separately, and rejects bad input", async () => {
    const take = (k: string, max = 3) => as({ role: "service_role" }, async () => (await db.query<{ ok: boolean }>(`select take_rate_limit('${k}', ${max}, 3600) as ok`)).rows[0].ok);
    expect([await take("a"), await take("a"), await take("a"), await take("a"), await take("a")]).toEqual([true, true, true, false, false]);
    expect(await take("b")).toBe(true); // another key has its own budget
    await as({ role: "service_role" }, () => expectDenied(db.query(`select take_rate_limit('a', 0, 60)`)));
  });
  it("0007 can be applied twice (idempotent)", async () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0007_passkey_sessions_rate_limits.sql"), "utf8");
    await db.exec(sql); await db.exec(sql);
  });
  it("0006 can be applied twice (idempotent)", async () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0006_passkeys.sql"), "utf8");
    await db.exec(sql); await db.exec(sql);
  });
});

describe("organization profile (0008): description, logo and the org-logos bucket", () => {
  const logo = (org: string, f = "logo-0123456789ab.png") => `${org}/${f}`;
  const putFile = (uid: string | null, name: string) => as(uid ? as_(uid) : { role: "anon" }, () => db.query(`insert into storage.objects (bucket_id, name) values ('org-logos', '${name}')`));
  const names = (uid: string) => as(as_(uid), async () => (await db.query<{ name: string }>(`select name from storage.objects where bucket_id = 'org-logos' order by name`)).rows.map((r) => r.name));
  const clean = () => db.exec(`delete from storage.objects where bucket_id = 'org-logos'`);

  it("the bucket is public to read, at most 1 MB, PNG only", async () => {
    const b = (await db.query<{ public: boolean; file_size_limit: string; allowed_mime_types: string[] }>(`select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'org-logos'`)).rows[0];
    expect(b.public).toBe(true);
    expect(Number(b.file_size_limit)).toBe(1024 * 1024);
    expect(b.allowed_mime_types).toEqual(["image/png"]);
  });
  it("only admins of the organization add files, and only inside their own folder", async () => {
    await putFile(U.alice, logo(ORG_A));                                              // admin of A, folder of A: ok
    await expectDenied(putFile(U.alice, logo(ORG_B)));                                 // admin of A, folder of B
    await expectDenied(putFile(U.dave, logo(ORG_A, "evil.png")));                      // admin of B, folder of A
    for (const who of [U.bob, U.carol, U.eve]) await expectDenied(putFile(who, logo(ORG_A, "x.png"))); // solicitante, lector, nobody
    await expectDenied(putFile(null, logo(ORG_A, "anon.png")));
    for (const bad of ["logo.png", "not-a-uuid/logo.png", `${ORG_A.slice(0, 35)}/logo.png`, `../${ORG_A}/x.png`]) await expectDenied(putFile(U.alice, bad));
    await clean();
  });
  it("admins see and delete only their own organization's logos; everyone else sees none through the API", async () => {
    await db.exec(`insert into storage.objects (bucket_id, name) values ('org-logos','${logo(ORG_A)}'),('org-logos','${logo(ORG_B)}')`);
    expect(await names(U.alice)).toEqual([logo(ORG_A)]);
    expect(await names(U.dave)).toEqual([logo(ORG_B)]);
    for (const who of [U.bob, U.carol, U.eve]) expect(await names(who)).toEqual([]);
    await as(as_(U.bob), async () => { expect((await db.query(`delete from storage.objects where bucket_id = 'org-logos' returning id`)).rows).toHaveLength(0); });
    await as(as_(U.alice), async () => { expect((await db.query(`delete from storage.objects where bucket_id = 'org-logos' returning name`)).rows.map((r) => (r as { name: string }).name)).toEqual([logo(ORG_A)]); });
    expect(await names(U.dave)).toEqual([logo(ORG_B)]); // B's logo is untouched
    await clean();
  });
  it("the logo path must be exactly '<org id>/logo-<12 hex>.png': no other folder, no '..', no other names", async () => {
    const tryPath = (p: string) => as(as_(U.alice), async () => { try { return (await db.query(`update organizations set logo_path = '${p}' where id = '${ORG_A}' returning id`)).rows.length; } catch { return "denied"; } });
    expect(await tryPath(`${ORG_A}/logo-0123456789ab.png`)).toBe(1);
    expect(await tryPath(`${ORG_A}/logo-ABCDEF012345.png`)).toBe("denied");   // upper case hex
    for (const bad of [
      `${ORG_B}/logo-0123456789ab.png`,            // another organization's folder
      `${ORG_A}/../${ORG_B}/logo-0123456789ab.png`, // traversal
      `${ORG_A}/../logo-0123456789ab.png`,
      `${ORG_A}/sub/logo-0123456789ab.png`,        // sub-folder
      `${ORG_A}/logo-0123456789ab.png/extra`,      // trailing path
      `${ORG_A}/logo-0123456789a.png`,             // 11 hex
      `${ORG_A}/logo-0123456789abc.png`,            // 13 hex
      `${ORG_A}/logo-0123456789ab.jpg`,            // wrong extension
      `${ORG_A}/logo-0123456789ab.png.exe`,
      `${ORG_A}/evil.png`,
      `/${ORG_A}/logo-0123456789ab.png`,
      `${ORG_A}/logo-0123456789ab.png\n`,          // trailing newline
      `${ORG_A}logo-0123456789ab.png`,
      "logo-0123456789ab.png", "",
    ]) expect(await tryPath(bad), JSON.stringify(bad)).toBe("denied");
    expect(await as(as_(U.alice), async () => (await db.query(`update organizations set logo_path = null where id = '${ORG_A}' returning id`)).rows.length)).toBe(1);
  });
  it("the description is capped at 280 characters and the logo path must be in the organization's own folder", async () => {
    const set = (uid: string, col: string, val: string | null) => as(as_(uid), async () => (await db.query(`update organizations set ${col} = ${val === null ? "null" : `'${val}'`} where id = '${ORG_A}' returning id`)).rows.length);
    expect(await set(U.alice, "description", "x".repeat(280))).toBe(1);
    await as(as_(U.alice), () => expectDenied(db.query(`update organizations set description = '${"x".repeat(281)}' where id = '${ORG_A}'`)));
    expect(await set(U.alice, "logo_path", logo(ORG_A))).toBe(1);
    await as(as_(U.alice), () => expectDenied(db.query(`update organizations set logo_path = '${logo(ORG_B)}' where id = '${ORG_A}'`))); // another org's file
    expect(await set(U.alice, "logo_path", null)).toBe(1);
    expect(await set(U.alice, "description", null)).toBe(1);
  });
  it("only an admin edits the profile: a solicitante or lector updates nothing, and nobody edits another organization", async () => {
    for (const who of [U.bob, U.carol]) {
      expect(await as(as_(who), async () => (await db.query(`update organizations set description = 'hi', name = 'Hacked' where id = '${ORG_A}' returning id`)).rows.length)).toBe(0);
    }
    expect(await as(as_(U.alice), async () => (await db.query(`update organizations set description = 'hi' where id = '${ORG_B}' returning id`)).rows.length)).toBe(0);
    expect((await db.query<{ name: string }>(`select name from organizations where id = '${ORG_A}'`)).rows[0].name).not.toBe("Hacked");
  });
  it("0008 can be applied twice (idempotent)", async () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0008_org_profile.sql"), "utf8");
    await db.exec(sql); await db.exec(sql);
  });
});

describe("public profile: fund photos and impact metrics (migration 0010)", () => {
  const PHOTO = `${ORG_A}/${FUND_A}/photo-0123456789ab.webp`;
  const ins = (uid: string, org = ORG_A, fund = FUND_A, path = PHOTO) => as(as_(uid), async () => (await db.query(`insert into fund_photos (org_id, fund_id, path, caption) values ('${org}','${fund}','${path}','Cap') returning id`)).rows.length);
  const publicRows = (table: string) => as({ role: "anon" }, async () => (await db.query(`select * from ${table}`)).rows.length);

  it("admins write photos and metrics; others, and admins of another organization, cannot", async () => {
    expect(await ins(U.alice)).toBe(1);
    for (const uid of [U.bob, U.carol, U.eve, U.dave]) await expect(ins(uid), uid).rejects.toThrow();
    await as(as_(U.alice), async () => { await db.query(`insert into fund_metrics (org_id, fund_id, position, value, label) values ('${ORG_A}','${FUND_A}',0,'120','people came')`); });
    await as(as_(U.bob), async () => expectDenied(db.query(`insert into fund_metrics (org_id, fund_id, position, value, label) values ('${ORG_A}','${FUND_A}',1,'3','events')`)));
    // a fund of another organization cannot be used (composite foreign key)
    await expect(ins(U.alice, ORG_A, FUND_B, `${ORG_A}/${FUND_B}/photo-0123456789ab.webp`)).rejects.toThrow();
  });
  it("at most 6 metrics per fund and no path outside the fund's own folder", async () => {
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`insert into fund_metrics (org_id, fund_id, position, value, label) values ('${ORG_A}','${FUND_A}',6,'1','x')`));
      await expectDenied(db.query(`insert into fund_metrics (org_id, fund_id, position, value, label) values ('${ORG_A}','${FUND_A}',0,'1','dup')`));
    });
    await expect(ins(U.alice, ORG_A, FUND_A, `${ORG_B}/${FUND_A}/photo-0123456789ab.webp`)).rejects.toThrow();
  });
  it("the public sees nothing until BOTH the fund is public and the organization's profile is on", async () => {
    expect(await publicRows("fund_photos")).toBe(0);
    expect(await publicRows("fund_metrics")).toBe(0);
    await asServer(() => db.exec(`update funds set public_profile = true where id = '${FUND_A}'`));
    expect(await publicRows("fund_photos")).toBe(0); // the organization's profile is still off
    await asServer(() => db.exec(`update organizations set public_page = true, slug = 'org-a-test' where id = '${ORG_A}'`));
    expect(await publicRows("fund_photos")).toBe(1);
    expect(await publicRows("fund_metrics")).toBe(1);
    await asServer(() => db.exec(`update funds set public_profile = false where id = '${FUND_A}'`));
    expect(await publicRows("fund_photos")).toBe(0);
  });
  it("anon cannot read the organizations, funds or write anything", async () => {
    await as({ role: "anon" }, async () => {
      await expectDenied(db.query("select * from organizations"));
      await expectDenied(db.query("select * from funds"));
      await expectDenied(db.query(`insert into fund_metrics (org_id, fund_id, position, value, label) values ('${ORG_A}','${FUND_A}',2,'1','x')`));
    });
  });
  it("only admins turn the profile and a fund's public flag on", async () => {
    const up = (uid: string, sql: string) => as(as_(uid), async () => (await db.query(`${sql} returning id`)).rows.length);
    expect(await up(U.alice, `update organizations set links = '[{"url":"https://a.test"}]' where id = '${ORG_A}'`)).toBe(1);
    for (const uid of [U.bob, U.carol, U.dave, U.eve]) expect(await up(uid, `update funds set public_profile = true where id = '${FUND_A}'`), uid).toBe(0);
    await as(as_(U.alice), async () => expectDenied(db.query(`update organizations set links = '[1,2,3,4,5,6]' where id = '${ORG_A}'`)));
  });
});

describe("Wallets: one verified wallet per person (migration 0011)", () => {
  const G1 = "G" + "A".repeat(55);
  const G2 = "G" + "B".repeat(55);
  const CTRL = "G" + "C".repeat(55);
  const link = (uid: string, wallet = G1) => asServer(() => db.query(`select link_user_wallet('${uid}', '${wallet}', '${CTRL}')`));

  it("only the server links a wallet; a person cannot write, and reads only their own", async () => {
    await as(as_(U.bob), async () => expectDenied(db.query(`insert into user_wallets (user_id, wallet, control_key) values ('${U.bob}', '${G1}', '${CTRL}')`)));
    await link(U.bob);
    expect(await as(as_(U.bob), async () => (await db.query(`select * from user_wallets`)).rows.length)).toBe(1);
    expect(await as(as_(U.carol), async () => (await db.query(`select * from user_wallets`)).rows.length)).toBe(0);
    expect(await as({ role: "anon" }, async () => (await db.query(`select * from user_wallets`).catch(() => ({ rows: [] }))).rows.length)).toBe(0);
    await as(as_(U.bob), async () => expectDenied(db.query(`select link_user_wallet('${U.bob}', '${G2}', '${CTRL}')`)));
  });
  it("copies the wallet, verified, to the person's member rows and never overwrites another wallet", async () => {
    const row = (await db.query<{ wallet: string; wallet_verified_at: string | null }>(`select wallet, wallet_verified_at from members where id = '${M.bob}'`)).rows[0];
    expect(row.wallet).toBe(G1);
    expect(row.wallet_verified_at).not.toBeNull();
    await expect(link(U.bob, G2)).rejects.toThrow(/wallet_conflict/);
    expect((await db.query<{ wallet: string }>(`select wallet from user_wallets where user_id = '${U.bob}'`)).rows[0].wallet).toBe(G1);
  });
  it("a wallet belongs to one person only, and only a confirmed email resolves to its wallet", async () => {
    await expect(link(U.carol, G1)).rejects.toThrow();
    expect((await asServer(() => db.query<{ wallet_for_email: string | null }>(`select wallet_for_email('BOB@a.test')`))).rows[0].wallet_for_email).toBe(G1);
    expect((await asServer(() => db.query<{ wallet_for_email: string | null }>(`select wallet_for_email('nobody@a.test')`))).rows[0].wallet_for_email).toBeNull();
    await as(as_(U.bob), async () => expectDenied(db.query(`select wallet_for_email('bob@a.test')`)));
  });
  it("remembers the login method that linked the wallet (0018): the first one stays, only a replaced link overwrites it", async () => {
    const q = async () => (await db.query<{ login_method: string | null }>(`select login_method from user_wallets where user_id = '${U.bob}'`)).rows[0].login_method;
    const set = (m: string, force = false) => asServer(() => db.query(`select set_wallet_login_method('${U.bob}', '${m}', ${force})`));
    expect(await q()).toBeNull();               // an existing row: method unknown
    await set("google"); expect(await q()).toBe("google");
    await set("email"); expect(await q()).toBe("google"); // the first one stays
    await set("email", true); expect(await q()).toBe("email"); // a replaced link takes the new one
    await set("bogus"); expect(await q()).toBe("email");   // unknown values are ignored
    await as(as_(U.bob), async () => expectDenied(db.query(`select set_wallet_login_method('${U.bob}', 'google', true)`)));
  });
  it("sign-in challenges (0019): one use only, only for their wallet, never readable from the client, and expiring", async () => {
    const issue = async (w: string) => (await asServer(() => db.query<{ nonce: string }>(`select * from issue_login_nonce('${w}', 300)`))).rows[0].nonce;
    const use = async (w: string, n: string) => (await asServer(() => db.query(`select * from consume_login_nonce('${w}', '${n}')`))).rows.length;
    const n = await issue(G1);
    expect(await use(G2, n)).toBe(0);   // another wallet cannot use it
    expect(await use(G1, n)).toBe(1);   // the right wallet, once
    expect(await use(G1, n)).toBe(0);   // never twice
    const expired = (await asServer(() => db.query<{ nonce: string }>(`select * from issue_login_nonce('${G1}', -1)`))).rows[0].nonce;
    expect(await use(G1, expired)).toBe(0);
    await as(as_(U.bob), async () => expectDenied(db.query(`select * from login_nonces`)));
    await as({ role: "anon" }, async () => expectDenied(db.query(`select issue_login_nonce('${G1}', 300)`)));
  });
  it("0018 can be applied twice (idempotent)", async () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0018_wallet_login_method.sql"), "utf8");
    await db.exec(sql); await db.exec(sql);
  });
  it("0011 can be applied twice (idempotent)", async () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0011_user_wallets.sql"), "utf8");
    await db.exec(sql); await db.exec(sql);
  });
});

describe("invites (migration 0012: app-generated invitations)", () => {
  const server = { role: "service_role" as const };
  const NEWBIE = "00000000-0000-4000-8000-0000006a0001";
  const OTHER = "00000000-0000-4000-8000-0000006a0002";
  const ins = (org: string, role: string, email: string | null, code: string, by: string, expires = "now() + interval '7 days'") =>
    as(server, async () => (await db.query<{ id: string }>(`insert into invites (org_id, role, email, code_hash, token_hash, created_by, expires_at) values ($1,$2,$3,$4,$5,$6,${expires}) returning id`, [org, role, email, `c-${code}`, `t-${code}`, by])).rows[0].id);
  const redeem = async (invite: string, user: string) => (await as(server, () => db.query<{ o: string | null }>(`select accept_app_invite($1, $2) as o`, [invite, user]))).rows[0].o;

  beforeAll(async () => { await db.exec(`insert into auth.users (id, email) values ('${NEWBIE}','newbie@x.test'), ('${OTHER}','other@x.test')`); });

  it("only the server writes; admins read their own org's invitations; everyone else reads nothing", async () => {
    const a = await ins(ORG_A, "lector", null, "AAAA", U.alice);
    await ins(ORG_B, "lector", null, "BBBB", U.dave);
    await as(as_(U.alice), async () => {
      await expectDenied(db.query(`insert into invites (org_id, role, code_hash, token_hash, created_by) values ('${ORG_A}','lector','x','y','${U.alice}')`));
      await expectDenied(db.query(`update invites set role = 'solicitante' where id = '${a}'`));
      await expectDenied(db.query(`delete from invites where id = '${a}'`));
      expect((await db.query(`select 1 from invites where org_id = '${ORG_A}'`)).rows.length).toBeGreaterThan(0);
      expect((await db.query(`select 1 from invites where org_id = '${ORG_B}'`)).rows).toHaveLength(0);
    });
    for (const uid of [U.bob, U.carol, U.eve]) await as(as_(uid), async () => expect((await db.query(`select 1 from invites`)).rows).toHaveLength(0));
    await as({ role: "anon" }, () => expectDenied(db.query(`select * from invites`)));
  });
  it("the table refuses role admin and malformed emails, and the code hash is unique", async () => {
    await expectDenied(ins(ORG_A, "admin", null, "ADM1", U.alice));
    await expectDenied(ins(ORG_A, "lector", "Not An Email", "BAD1", U.alice));
    await ins(ORG_A, "lector", null, "DUP1", U.alice);
    await expectDenied(ins(ORG_A, "lector", null, "DUP1", U.alice));
  });
  it("redeeming makes the person a member with the invited role, once", async () => {
    const id = await ins(ORG_A, "lector", null, "ONCE", U.alice);
    expect(await redeem(id, NEWBIE)).toBe(ORG_A);
    expect((await db.query<{ role: string }>(`select role from members where org_id = $1 and user_id = $2`, [ORG_A, NEWBIE])).rows[0].role).toBe("lector");
    expect(await redeem(id, OTHER)).toBeNull(); // single use: the second person gets nothing
    expect((await db.query(`select 1 from members where org_id = $1 and user_id = $2`, [ORG_A, OTHER])).rows).toHaveLength(0);
  });
  it("an expired invitation cannot be redeemed", async () => {
    const id = await ins(ORG_A, "lector", null, "OLD1", U.alice, "now() - interval '1 minute'");
    expect(await redeem(id, OTHER)).toBeNull();
  });
  it("an invitation locked to an email only works for that address", async () => {
    const id = await ins(ORG_B, "solicitante", "newbie@x.test", "LOCK", U.dave);
    expect(await redeem(id, OTHER)).toBeNull();
    expect(await redeem(id, NEWBIE)).toBe(ORG_B);
  });
  it("redeeming never escalates an existing member and nobody can call it as a normal user", async () => {
    const id = await ins(ORG_A, "lector", null, "ESC1", U.alice);
    expect(await redeem(id, U.bob)).toBe(ORG_A); // bob is already a solicitante here
    expect((await db.query<{ role: string }>(`select role from members where org_id = $1 and user_id = $2`, [ORG_A, U.bob])).rows[0].role).toBe("solicitante");
    await as(as_(U.alice), () => expectDenied(db.query(`select accept_app_invite('${id}', '${U.alice}')`)));
  });
});

describe("admin_invites by link + code (migration 0013)", () => {
  const server = { role: "service_role" as const };
  const NEW = "00000000-0000-4000-8000-0000007a0001";
  const NEW2 = "00000000-0000-4000-8000-0000007a0002";
  const mk = (code: string, over = "") => as(server, async () => (await db.query<{ id: string }>(`insert into admin_invites (org_id, invited_by, code_hash, token_hash ${over ? ", expires_at" : ""}) values ('${ORG_A}','${U.alice}','ac-${code}','at-${code}' ${over ? `, ${over}` : ""}) returning id`)).rows[0].id);
  const accept = async (id: string, uid: string) => (await as(server, () => db.query<{ o: string | null }>(`select accept_admin_invite($1, $2) as o`, [id, uid]))).rows[0].o;
  beforeAll(async () => { await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${NEW}','newadmin@x.test', now()), ('${NEW2}','second@x.test', now())`); });

  it("an invitation can exist without an email; accepting binds the accepting account's email, once", async () => {
    const id = await mk("ONE1");
    expect(await accept(id, NEW)).toBe(ORG_A);
    const row = (await db.query<{ email: string; accepted_by: string }>(`select email, accepted_by from admin_invites where id = $1`, [id])).rows[0];
    expect(row).toMatchObject({ email: "newadmin@x.test", accepted_by: NEW });
    expect(await accept(id, NEW2)).toBeNull(); // single use
  });
  it("an expired invitation cannot be accepted, and nobody but the server can call it", async () => {
    const id = await mk("OLD2", "now() - interval '1 minute'");
    expect(await accept(id, NEW2)).toBeNull();
    await as(as_(U.alice), () => expectDenied(db.query(`select accept_admin_invite('${id}', '${U.alice}')`)));
  });
  it("the same email cannot hold two invitations in one organization (second accept returns null, not an error)", async () => {
    const a = await mk("TWO1"), b = await mk("TWO2");
    expect(await accept(a, NEW2)).toBe(ORG_A);
    expect(await accept(b, NEW2)).toBeNull();
  });
});

describe("has_pending_admin_invite (migration 0014)", () => {
  const server = { role: "service_role" as const };
  const P = "00000000-0000-4000-8000-0000007b0001";
  const pending = async (uid: string, email: string) => {
    await db.query(`select set_config('request.jwt.claim.email', $1, false)`, [email]);
    try { return (await as(as_(uid), () => db.query<{ p: boolean }>(`select has_pending_admin_invite() as p`))).rows[0].p; }
    finally { await db.query(`select set_config('request.jwt.claim.email', '', false)`); }
  };
  beforeAll(async () => {
    await db.exec(fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0014_pending_admin_invite_active.sql"), "utf8")); // the 0005 idempotency test above re-created the old function
    await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${P}','pend@x.test', now())`);
    await as(server, () => db.query(`insert into admin_invites (org_id, invited_by, email) values ($1, $2, 'pend@x.test')`, [ORG_A, U.alice]));
  });
  it("is true while the invited person is not yet an admin, false once they are one or were added on chain", async () => {
    expect(await pending(P, "pend@x.test")).toBe(true);
    await as(server, () => db.query(`update admin_invites set added_on_chain_at = now() where email = 'pend@x.test'`));
    expect(await pending(P, "pend@x.test")).toBe(false);
  });
  it("is false for someone who already is an admin of that organization even if the invitation row is still open", async () => {
    await as(server, () => db.query(`insert into admin_invites (org_id, invited_by, email) values ($1, $2, 'alice@x.test') on conflict do nothing`, [ORG_A, U.alice]));
    expect(await pending(U.alice, "alice@x.test")).toBe(false);
  });
});

describe("sync_team_roles (migration 0015)", () => {
  const server = { role: "service_role" as const };
  const W1 = "G" + "Q".repeat(55), W2 = "G" + "R".repeat(55), W3 = "G" + "S".repeat(55);
  const X = "00000000-0000-4000-8000-0000007c0001", Y = "00000000-0000-4000-8000-0000007c0002";
  const run = (wallets: string[] | null) => as(server, () => db.query<{ n: number }>(`select sync_team_roles($1, $2) as n`, [ORG_A, wallets]));
  const role = async (uid: string) => (await db.query<{ role: string }>(`select role from members where org_id = $1 and user_id = $2`, [ORG_A, uid])).rows[0]?.role;
  beforeAll(async () => {
    await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${X}','x7c@x.test', now()), ('${Y}','y7c@x.test', now())`);
    await as(server, async () => {
      await db.query(`insert into members (org_id, user_id, display_name, role, wallet, wallet_verified_at) values ($1, $2, 'Leaving', 'admin', $3, now())`, [ORG_A, X, W1]);
      await db.query(`insert into members (org_id, user_id, display_name, role) values ($1, $2, 'Arriving', 'lector')`, [ORG_A, Y]);
      await db.query(`insert into user_wallets (user_id, wallet, control_key) values ($1, $2, $3)`, [Y, W2, W3]);
    });
  });
  it("does nothing with an empty list, and nobody but the server can call it", async () => {
    expect((await run([])).rows[0].n).toBe(0);
    expect((await run(null)).rows[0].n).toBe(0);
    expect(await role(X)).toBe("admin");
    await as(as_(U.alice), () => expectDenied(db.query(`select sync_team_roles('${ORG_A}', array['${W1}'])`)));
  });
  it("demotes the admin whose wallet left the shared account and promotes the verified wallet that joined it", async () => {
    await run([W2, W3]);
    expect(await role(X)).toBe("lector");
    expect(await role(Y)).toBe("admin");
    const ev = await db.query<{ type: string }>(`select type from events where org_id = $1 and type in ('admin.removed') `, [ORG_A]);
    expect(ev.rows.length).toBeGreaterThan(0);
  });
});

describe("admin invitation accepted atomically (migration 0017)", () => {
  const server = { role: "service_role" as const };
  const ZEEK = "10000000-0000-4000-8000-0000000000e1", OTHER = "10000000-0000-4000-8000-0000000000e2";
  const Z1 = "00000000-0000-4000-8000-0000007d0001", Z2 = "00000000-0000-4000-8000-0000007d0002";
  const W1 = "G" + "T".repeat(55), W2 = "G" + "U".repeat(55);
  const q = <T extends object>(sql: string, args: unknown[] = []) => as(server, () => db.query<T>(sql, args));
  const pendingFor = async (uid: string, email: string) => {
    await db.query(`select set_config('request.jwt.claim.email', $1, false)`, [email]);
    try { return (await as(as_(uid), () => db.query<{ o: string }>(`select pending_admin_invite_orgs() as o`))).rows.map((r) => r.o); }
    finally { await db.query(`select set_config('request.jwt.claim.email', '', false)`); }
  };
  const members = async (org: string, uid: string) => (await db.query<{ role: string; wallet: string }>(`select role, wallet from members where org_id = $1 and user_id = $2`, [org, uid])).rows;
  const events = async (org: string) => (await db.query<{ n: number }>(`select count(*)::int as n from events where org_id = $1 and type = 'admin.activated'`, [org])).rows[0].n;
  const invite = async (uid: string, org: string) => (await db.query<{ accepted_at: string | null; accepted_by: string | null }>(`select accepted_at, accepted_by from admin_invites where org_id = $1 and email = (select lower(email) from auth.users where id = $2)`, [org, uid])).rows[0];

  beforeAll(async () => {
    await db.exec(fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0017_admin_invite_accept_atomic.sql"), "utf8")); // earlier tests re-created the older functions
    await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${Z1}','zeek@x.test', now()), ('${Z2}','zeek2@x.test', now())`);
    await db.exec(`insert into organizations (id, name, multisig_ref, treasury_address, asset, threshold, created_by) values
      ('${ZEEK}','ZEEK','msZeek','tZeek','{"code":"USDC","id":"m","decimals":7}',2,'${U.alice}'),
      ('${OTHER}','Other','msOther','tOther','{"code":"USDC","id":"m","decimals":7}',2,'${U.alice}')`);
    await q(`insert into user_wallets (user_id, wallet, control_key) values ($1, $2, $2), ($3, $4, $4)`, [Z1, W1, Z2, W2]);
    // The real case: the wallet is linked and was added on chain, but nobody accepted the invitation and there is no members row.
    await q(`insert into admin_invites (org_id, invited_by, email, wallet, wallet_linked_at, added_on_chain_at) values ($1, $2, 'zeek@x.test', $3, now(), now())`, [ZEEK, U.alice, W1]);
  });

  it("the half-done invitation is pending, then reconcile completes it: accepted, member admin with the wallet, one event", async () => {
    expect(await pendingFor(Z1, "zeek@x.test")).toEqual([ZEEK]);
    expect((await q<{ n: number }>(`select reconcile_admin_invites($1) as n`, [Z1])).rows[0].n).toBe(1);
    expect(await members(ZEEK, Z1)).toEqual([{ role: "admin", wallet: W1 }]);
    const inv = await invite(Z1, ZEEK);
    expect(inv.accepted_at).not.toBeNull();
    expect(inv.accepted_by).toBe(Z1);
    expect(await events(ZEEK)).toBe(1);
    expect(await pendingFor(Z1, "zeek@x.test")).toEqual([]);
  });
  it("is idempotent: running it again changes nothing and logs nothing more", async () => {
    expect((await q<{ n: number }>(`select reconcile_admin_invites($1) as n`, [Z1])).rows[0].n).toBe(0);
    await q(`select activate_invited_admin($1, $2, $3, 'zeek')`, [Z1, ZEEK, W1]);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from members where org_id = $1 and user_id = $2`, [ZEEK, Z1])).rows[0].n).toBe(1);
    expect(await events(ZEEK)).toBe(1);
  });
  it("seat_admin_invites marks the wallet as added AND completes the acceptance in the same call", async () => {
    await q(`insert into admin_invites (org_id, invited_by, email, wallet, wallet_linked_at) values ($1, $2, 'zeek2@x.test', $3, now())`, [ZEEK, U.alice, W2]);
    expect(await members(ZEEK, Z2)).toEqual([]);
    expect((await q<{ n: number }>(`select seat_admin_invites($1, $2) as n`, [ZEEK, [W1, W2]])).rows[0].n).toBe(1);
    expect(await members(ZEEK, Z2)).toEqual([{ role: "admin", wallet: W2 }]);
    expect((await invite(Z2, ZEEK)).accepted_by).toBe(Z2);
    expect((await q<{ n: number }>(`select seat_admin_invites($1, $2) as n`, [ZEEK, [W1, W2]])).rows[0].n).toBe(0);
    expect(await events(ZEEK)).toBe(2);
    expect((await q<{ n: number }>(`select seat_admin_invites($1, $2) as n`, [ZEEK, []])).rows[0].n).toBe(0); // never runs with an empty list
  });
  it("a replaced admin (now a reader) is not promoted again by a reconcile", async () => {
    await q(`update members set role = 'lector' where org_id = $1 and user_id = $2`, [ZEEK, Z2]);
    expect((await q<{ n: number }>(`select reconcile_admin_invites($1) as n`, [Z2])).rows[0].n).toBe(0);
    expect((await members(ZEEK, Z2))[0].role).toBe("lector");
  });
  it("does not complete an invitation whose wallet is not the one the person proved, or that is not on chain yet", async () => {
    await q(`insert into admin_invites (org_id, invited_by, email, wallet, wallet_linked_at, added_on_chain_at) values ($1, $2, 'zeek2@x.test', $3, now(), now())`, [OTHER, U.alice, "G" + "V".repeat(55)]);
    expect((await q<{ n: number }>(`select reconcile_admin_invites($1) as n`, [Z2])).rows[0].n).toBe(0);
    await q(`update admin_invites set wallet = $1, added_on_chain_at = null where org_id = $2 and email = 'zeek2@x.test'`, [W2, OTHER]);
    expect((await q<{ n: number }>(`select reconcile_admin_invites($1) as n`, [Z2])).rows[0].n).toBe(0);
    expect(await members(OTHER, Z2)).toEqual([]);
  });
  it("pending means: not accepted, not expired, the organization exists and no members row. With several, the newest comes first", async () => {
    expect(await pendingFor(Z2, "zeek2@x.test")).toEqual([OTHER]); // ZEEK: already a member (a reader); OTHER: still open
    await q(`update admin_invites set expires_at = now() - interval '1 day' where org_id = $1 and email = 'zeek2@x.test'`, [OTHER]);
    expect(await pendingFor(Z2, "zeek2@x.test")).toEqual([]);
    await q(`update admin_invites set expires_at = now() + interval '7 days', accepted_at = now() where org_id = $1 and email = 'zeek2@x.test'`, [OTHER]);
    expect(await pendingFor(Z2, "zeek2@x.test")).toEqual([]);
    await q(`update admin_invites set accepted_at = null where org_id = $1 and email = 'zeek2@x.test'`, [OTHER]);
    await q(`insert into admin_invites (org_id, invited_by, email, created_at) values ($1, $2, 'zeek2@x.test', now() + interval '1 minute') on conflict do nothing`, [ORG_B, U.alice]);
    expect(await pendingFor(Z2, "zeek2@x.test")).toEqual([ORG_B, OTHER]);
    expect(await pendingFor(Z2, "someone-else@x.test")).toEqual([]);
  });
  it("only the server can reconcile or seat", async () => {
    await as(as_(U.alice), () => expectDenied(db.query(`select reconcile_admin_invites('${Z1}')`)));
    await as(as_(U.alice), () => expectDenied(db.query(`select seat_admin_invites('${ZEEK}', array['${W1}'])`)));
    await as(as_(U.alice), () => expectDenied(db.query(`select reconcile_org_admin_invites('${ZEEK}')`)));
  });
});
