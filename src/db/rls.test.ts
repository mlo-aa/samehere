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
    create table auth.users (id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), current_user) $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid);
    alter table storage.objects enable row level security;
    grant usage on schema auth, storage, public to anon, authenticated, service_role;
    grant execute on function auth.uid(), auth.role() to anon, authenticated, service_role;
    grant all on all tables in schema storage to authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  await db.exec(fs.readFileSync(path.resolve(process.cwd(), "supabase/migrations/0001_init.sql"), "utf8"));
  await db.exec(`
    insert into auth.users (id, email) values
      ('${U.alice}','alice@a.test'),('${U.bob}','bob@a.test'),('${U.carol}','carol@a.test'),('${U.dave}','dave@b.test'),('${U.eve}','eve@x.test'),('${U.bobby}','bobby@a.test');
    insert into organizations (id, name, multisig_ref, treasury_address, asset, threshold, created_by) values
      ('${ORG_A}','Org A','msA','vaultA','{"code":"USDC","id":"mint","decimals":6}',2,'${U.alice}'),
      ('${ORG_B}','Org B','msB','vaultB','{"code":"USDC","id":"mint","decimals":6}',2,'${U.dave}');
    insert into members (id, org_id, user_id, display_name, role, wallet) values
      ('${M.alice}','${ORG_A}','${U.alice}','Alice','admin','walletA'),
      ('${M.bob}','${ORG_A}','${U.bob}','Bob','solicitante',null),
      ('${M.bobby}','${ORG_A}','${U.bobby}','Bobby','solicitante',null),
      ('${M.carol}','${ORG_A}','${U.carol}','Carol','lector',null),
      ('${M.dave}','${ORG_B}','${U.dave}','Dave','admin','walletD');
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

  it("admin creates funds, assigns incomes and creates proposals", async () => {
    await as(as_(U.alice), async () => {
      const f = await db.query<{ id: string }>(`insert into funds (org_id, name) values ('${ORG_A}', 'Event') returning id`);
      expect(f.rows).toHaveLength(1);
      const upd = await db.query<{ assigned_at: string | null }>(`update incomes set fund_id = '${FUND_A}', payer_label = 'BAF' where id = '${INC_A}' returning assigned_at`);
      expect(upd.rows).toHaveLength(1);
      expect(upd.rows[0].assigned_at).not.toBeNull();
      expect((await db.query(`insert into proposals (expense_id, chain_ref) values ('${EXP_BOBBY}', '2') returning id`)).rows).toHaveLength(1);
      expect((await db.query("select * from expenses")).rows).toHaveLength(3);
    });
    await db.exec(`delete from proposals where expense_id = '${EXP_BOBBY}'; update incomes set fund_id = null, assigned_at = null, payer_label = null where id = '${INC_A}'; delete from funds where name = 'Event'`);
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
  it("only the server sets the execution signature of a proposal", async () => {
    await as(as_(U.alice), () => expectDenied(db.query(`update proposals set execute_signature = 'fake' where id = '${PROP_A}'`)));
    await as(as_(U.alice), async () => {
      expect((await db.query(`update proposals set status = 'aprobada' where id = '${PROP_A}' returning id`)).rows).toHaveLength(1);
    });
    await db.exec(`update proposals set status = 'activa' where id = '${PROP_A}'`);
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

describe("create_organization()", () => {
  const call = (uid: string | undefined, role: Who["role"] = "authenticated") =>
    as({ uid, role }, async () => (await db.query<{ id: string }>(
      `select public.create_organization('Org C','solana','msC','vaultC','{"code":"USDC","id":"m","decimals":6}'::jsonb,2,'Zed','walletZ') as id`,
    )).rows[0].id);

  it("creates the org and its first admin, readable by the creator only", async () => {
    const id = await call(U.eve);
    const seen = await as(as_(U.eve), async () => ({
      org: (await db.query<{ created_by: string }>(`select created_by from organizations where id = '${id}'`)).rows,
      me: (await db.query<{ role: string; wallet: string }>(`select role, wallet from members where org_id = '${id}'`)).rows,
      events: (await db.query(`select * from events where org_id = '${id}'`)).rows,
    }));
    expect(seen.org).toEqual([{ created_by: U.eve }]);
    expect(seen.me).toEqual([{ role: "admin", wallet: "walletZ" }]);
    expect(seen.events).toHaveLength(1);
    expect(await as(as_(U.dave), async () => (await db.query(`select * from organizations where id = '${id}'`)).rows.length)).toBe(0);
  });
  it("refuses anonymous callers", async () => {
    await expectDenied(call(undefined, "anon"));
  });
  it("clients cannot insert organizations or their first member directly", async () => {
    await as(as_(U.eve), async () => {
      await expectDenied(db.query(`insert into organizations (name, multisig_ref, treasury_address, asset, created_by) values ('x','m','v','{}', '${U.eve}')`));
    });
  });
  it("one multisig cannot back two organizations", async () => {
    await as(as_(U.eve), () => expectDenied(db.query(
      `select public.create_organization('Dup','solana','msA','x','{"code":"USDC","id":"m","decimals":6}'::jsonb,2,'Eve','w')`,
    )));
  });
  it("an admin must have a wallet", async () => {
    await expectDenied(db.query(`insert into members (org_id, user_id, display_name, role) values ('${ORG_B}', '${U.carol}', 'x', 'admin')`));
  });
});

describe("receipts bucket (private, org_id/expense_id/file)", () => {
  const list = (uid: string) => as(as_(uid), async () => (await db.query<{ name: string }>(`select name from storage.objects where bucket_id = 'receipts' order by name`)).rows.map((r) => r.name));
  it("the bucket is private", async () => {
    expect((await db.query<{ public: boolean }>(`select public from storage.buckets where id = 'receipts'`)).rows[0].public).toBe(false);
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
    await ins(U.alice, `${ORG_A}/${EXP_BOBBY}/by-admin.png`);
  });
  it("nobody can overwrite or delete receipts through the API", async () => {
    await as(as_(U.alice), async () => {
      expect((await db.query(`update storage.objects set name = 'x' returning id`)).rows).toHaveLength(0);
      expect((await db.query(`delete from storage.objects returning id`)).rows).toHaveLength(0);
    });
  });
});
