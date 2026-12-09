import type { SupabaseClient } from "@supabase/supabase-js";
import type { DemoDb } from "@/server/demo/plan";
import { DEMO_MARKER } from "@/server/demo/story";

const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (r.error || r.data === null) throw new Error(`${what}: ${r.error?.message ?? "no data"}`);
  return r.data;
};

/** DemoDb on a real Supabase project, with the SERVICE ROLE key (server side only). */
export function supabaseDemoDb(admin: SupabaseClient): DemoDb {
  return {
    async ensureUser(email) {
      for (let page = 1; page <= 25; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
        if (error) throw new Error(`listUsers: ${error.message}`);
        const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
        if (found) return found.id;
        if (data.users.length < 200) break;
      }
      const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
      if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
      return data.user.id;
    },

    async purgeDemoOrganizations() {
      const orgs = must(await admin.from("organizations").select("id").like("name", `%${DEMO_MARKER}`), "list demo organizations");
      for (const o of orgs) {
        const exps = must(await admin.from("expenses").select("id").eq("org_id", o.id), "list expenses");
        for (const e of exps) {
          const { data: files } = await admin.storage.from("receipts").list(`${o.id}/${e.id}`);
          if (files?.length) await admin.storage.from("receipts").remove(files.map((f) => `${o.id}/${e.id}/${f.name}`));
        }
        const { error } = await admin.rpc("purge_demo_organization", { _org: o.id });
        if (error) throw new Error(`purge_demo_organization (is migration 0002 applied?): ${error.message}`);
      }
      return orgs.length;
    },

    async createOrganization(i) {
      const { data, error } = await admin.rpc("create_organization", {
        _user: i.userId, _name: i.name, _chain: i.treasury.chain, _multisig_ref: i.treasury.multisigRef, _treasury_address: i.treasury.treasuryAddress,
        _asset: i.treasury.asset, _threshold: i.treasury.threshold, _display_name: i.displayName, _wallet: i.wallet,
      });
      if (error || !data) throw new Error(`create_organization: ${error?.message}`);
      return data as string;
    },
    async addMember(i) {
      const row = { org_id: i.orgId, display_name: i.displayName, role: i.role, wallet: i.wallet, wallet_verified_at: i.role === "admin" ? new Date().toISOString() : null };
      return must<{ id: string }>(await admin.from("members").insert(row).select("id").single(), "add member").id;
    },
    async createFund(orgId, name) {
      return must<{ id: string }>(await admin.from("funds").insert({ org_id: orgId, name }).select("id").single(), "create fund").id;
    },
    async createExpense(i) {
      return must<{ id: string }>(await admin.from("expenses").insert({
        org_id: i.orgId, fund_id: i.fundId, requester_id: i.requesterId, concept: i.concept, amount_units: i.amountUnits,
        payout_address: i.payoutAddress, category: i.category, ai_extraction: i.extraction,
      }).select("id").single(), "create request").id;
    },
    async uploadReceipt(path, bytes, contentType) {
      const { error } = await admin.storage.from("receipts").upload(path, bytes, { contentType, upsert: true });
      if (error) throw new Error(`upload receipt: ${error.message}`);
    },
    async setReceipt(i) {
      const { error } = await admin.from("expenses").update({ receipt_path: i.path, receipt_sha256: i.sha256, ai_status: "manual" }).eq("id", i.expenseId).eq("org_id", i.orgId);
      if (error) throw new Error(`save receipt: ${error.message}`);
    },
  };
}
