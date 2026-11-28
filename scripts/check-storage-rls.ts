// Checks the `receipts` bucket policies on a REAL Supabase project with two users of two different organizations.
// It creates temporary users, organizations and expenses, tries to cross the org boundary, and cleans up.
//
//   NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... pnpm tsx scripts/check-storage-rls.ts
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL_ || !ANON || !SERVICE) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY");
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(URL_, SERVICE, opts);
const PDF = new TextEncoder().encode("%PDF-1.4\n%storage rls check");
const results: { name: string; pass: boolean; detail?: string }[] = [];
const check = (name: string, pass: boolean, detail?: string) => { results.push({ name, pass, detail }); console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };

async function makeUser(tag: string) {
  const email = `rls-${tag}-${randomUUID().slice(0, 8)}@example.test`, password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser: ${error?.message}`);
  const client = createClient(URL_!, ANON!, opts);
  const { error: e2 } = await client.auth.signInWithPassword({ email, password });
  if (e2) throw new Error(`signIn: ${e2.message}`);
  return { id: data.user.id, client };
}
async function makeOrg(tag: string, userId: string) {
  const { data: org, error } = await admin.from("organizations").insert({ name: `RLS ${tag}`, multisig_ref: `rls-${tag}-${randomUUID()}`, treasury_address: "v", asset: { code: "USDC", id: "m", decimals: 6 }, created_by: userId }).select("id").single();
  if (error || !org) throw new Error(`org: ${error?.message}`);
  const { data: member } = await admin.from("members").insert({ org_id: org.id, user_id: userId, display_name: tag, role: "solicitante" }).select("id").single();
  const { data: fund } = await admin.from("funds").insert({ org_id: org.id, name: "f" }).select("id").single();
  const { data: exp } = await admin.from("expenses").insert({ org_id: org.id, fund_id: fund!.id, requester_id: member!.id, concept: "c", amount_units: "1", payout_address: "p" }).select("id").single();
  return { orgId: org.id as string, expenseId: exp!.id as string };
}
const up = (c: SupabaseClient, path: string, body: Uint8Array | Blob, type: string, upsert = false) => c.storage.from("receipts").upload(path, body, { contentType: type, upsert });

async function main() {
  const A = await makeUser("a"), B = await makeUser("b");
  const a = await makeOrg("a", A.id), b = await makeOrg("b", B.id);
  const pathA = `${a.orgId}/${a.expenseId}/receipt.pdf`, pathB = `${b.orgId}/${b.expenseId}/receipt.pdf`;
  const anon = createClient(URL_!, ANON!, opts);
  try {
    check("user A uploads a PDF to their own expense", !(await up(A.client, pathA, PDF, "application/pdf")).error);
    check("user B uploads a PDF to their own expense", !(await up(B.client, pathB, PDF, "application/pdf")).error);
    check("user B CANNOT upload into org A's folder", !!(await up(B.client, `${a.orgId}/${a.expenseId}/evil.pdf`, PDF, "application/pdf")).error);
    check("user B CANNOT upload under org A's id with their own expense", !!(await up(B.client, `${a.orgId}/${b.expenseId}/evil.pdf`, PDF, "application/pdf")).error);
    check("user A CANNOT upload into org B's folder", !!(await up(A.client, `${b.orgId}/${b.expenseId}/evil.pdf`, PDF, "application/pdf")).error);
    check("user A reads their own receipt", !(await A.client.storage.from("receipts").download(pathA)).error);
    check("user B CANNOT read org A's receipt", !!(await B.client.storage.from("receipts").download(pathA)).error);
    check("user B CANNOT get a signed link to org A's receipt", !!(await B.client.storage.from("receipts").createSignedUrl(pathA, 60)).error);
    check("user B CANNOT list org A's folder", ((await B.client.storage.from("receipts").list(`${a.orgId}/${a.expenseId}`)).data ?? []).length === 0);
    check("signed-out visitor CANNOT read a receipt", !!(await anon.storage.from("receipts").download(pathA)).error);
    check("no public URL works for the private bucket", (await fetch(`${URL_}/storage/v1/object/public/receipts/${pathA}`)).status >= 400);
    check("user A CANNOT overwrite their receipt (upsert)", !!(await up(A.client, pathA, new TextEncoder().encode("%PDF-1.4\nforged"), "application/pdf", true)).error);
    check("user A CANNOT delete a receipt", ((await A.client.storage.from("receipts").remove([pathA])).data ?? []).length === 0);
    check("bucket refuses a GIF", !!(await up(A.client, `${a.orgId}/${a.expenseId}/x.gif`, new TextEncoder().encode("GIF89a"), "image/gif")).error);
    check("bucket refuses a file over 5 MB", !!(await up(A.client, `${a.orgId}/${a.expenseId}/big.pdf`, new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]), "application/pdf")).error);
  } finally {
    await admin.storage.from("receipts").remove([pathA, pathB]);
    for (const o of [a, b]) await admin.from("organizations").delete().eq("id", o.orgId);
    for (const u of [A, B]) await admin.auth.admin.deleteUser(u.id);
  }
  const failed = results.filter((r) => !r.pass);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exit(1);
}
main().catch((e) => { console.error(e); process.exit(1); });
