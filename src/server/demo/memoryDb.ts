import type { TreasuryRef } from "@/chain/port";
import { DEMO_MARKER } from "./story";
import type { DemoDb } from "./plan";

/** In-memory DemoDb: lets tests and the devnet rehearsal run the seed without a database. */
export function createMemoryDemoDb() {
  const orgs = new Map<string, { name: string; treasury: TreasuryRef; members: { id: string; name: string; role: string; wallet: string | null }[]; funds: { id: string; name: string }[]; expenses: Record<string, unknown>[] }>();
  const files = new Map<string, Uint8Array>();
  const users = new Map<string, string>();
  let n = 0;
  const id = (p: string) => `${p}-${++n}`;
  const db: DemoDb = {
    ensureUser: async (email) => { if (!users.has(email)) users.set(email, id("user")); return users.get(email)!; },
    purgeDemoOrganizations: async () => {
      let removed = 0;
      for (const [oid, o] of [...orgs]) if (o.name.endsWith(DEMO_MARKER)) { for (const k of [...files.keys()]) if (k.startsWith(`${oid}/`)) files.delete(k); orgs.delete(oid); removed++; }
      return removed;
    },
    createOrganization: async ({ name, treasury, displayName, wallet }) => { const oid = id("org"); orgs.set(oid, { name, treasury, members: [{ id: id("m"), name: displayName, role: "admin", wallet }], funds: [], expenses: [] }); return oid; },
    addMember: async ({ orgId, displayName, role, wallet }) => { const m = { id: id("m"), name: displayName, role, wallet }; orgs.get(orgId)!.members.push(m); return m.id; },
    createFund: async (orgId, name) => { const f = { id: id("fund"), name }; orgs.get(orgId)!.funds.push(f); return f.id; },
    createExpense: async (i) => { const e = { id: id("exp"), ...i }; orgs.get(i.orgId)!.expenses.push(e); return e.id; },
    uploadReceipt: async (path, bytes) => { files.set(path, bytes); },
    setReceipt: async ({ orgId, expenseId, path, sha256 }) => { Object.assign(orgs.get(orgId)!.expenses.find((e) => e.id === expenseId)!, { receipt_path: path, receipt_sha256: sha256 }); },
  };
  return { db, orgs, files, users };
}
