// The public profile of a community (/c/<slug>) and the page of each public fund (/c/<slug>/f/<id>). Like the fund report they are built
// from an explicit allowlist: the queries ask only for the columns used below, so they cannot leak concepts, requester or member names,
// emails, payout addresses, receipt FILES, nor the organization's total balance. Funds the admins did not mark public are never queried
// for figures at all. The receipt appears only as its SHA-256. Server only (service role).
import { logoUrlOf } from "@/domain/orgProfile";
import { linkLabel, photoUrlOf } from "@/domain/publicProfile";
import { sumUnits } from "@/domain/money";
import type { PublicDb } from "./publicReport";

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PublicPayment {
  amountUnits: string; category: string | null; provider: string | null; receiptSha256: string | null;
  signature: string; explorerUrl: string; requestedAt: string; verifiedAt: string; needed: number;
}
export interface PublicFundSummary { id: string; name: string; description: string | null; budgetUnits: string | null; receivedUnits: string; spentUnits: string; paymentCount: number }
export interface PublicOrgHeader {
  slug: string; orgName: string; description: string | null; logoUrl: string | null; links: { url: string; label: string }[];
  asset: { code: string; decimals: number }; chain: "solana" | "stellar";
}
export interface PublicProfile extends PublicOrgHeader { funds: PublicFundSummary[] }
export interface PublicFund extends PublicOrgHeader {
  fund: PublicFundSummary; payments: PublicPayment[]; photos: { url: string; caption: string | null }[]; metrics: { value: string; label: string }[];
}

type Result<T> = PromiseLike<{ data: T | null; error: { message: string } | null }>;
interface Q { eq(c: string, v: string): Q; in(c: string, v: string[]): Q; not(c: string, op: string, v: null): Q; maybeSingle(): Result<Record<string, unknown>>; then: Result<Record<string, unknown>[]>["then"] }

async function loadOrg(db: PublicDb, slug: string, supabaseUrl?: string) {
  if (!SLUG_RE.test(slug) || slug.length < 3 || slug.length > 48) return null;
  const { data: org, error } = await (db.from("organizations").select("id, name, description, logo_path, asset, chain, public_page, links, declared_threshold").eq("slug", slug) as unknown as Q).maybeSingle();
  if (error) throw new Error(error.message);
  // An unknown slug and a profile that is off look the same from outside.
  if (!org || org.public_page !== true) return null;
  const asset = org.asset as { code?: string; decimals?: number } | undefined;
  if (!asset?.code || typeof asset.decimals !== "number") return null;
  const links = (Array.isArray(org.links) ? org.links : []).flatMap((l) => (typeof (l as { url?: unknown })?.url === "string" ? [(l as { url: string }).url] : []))
    .filter((u) => /^https:\/\//.test(u)).slice(0, 5).map((url) => ({ url, label: linkLabel(url) }));
  const header: PublicOrgHeader = {
    slug, orgName: org.name as string, description: (org.description as string | null) ?? null, logoUrl: logoUrlOf(supabaseUrl, org.logo_path as string | null), links,
    asset: { code: asset.code, decimals: asset.decimals }, chain: org.chain === "stellar" ? "stellar" : "solana",
  };
  return { header, orgId: org.id as string, needed: Number(org.declared_threshold) || 1 };
}

const rowsOf = async (q: unknown) => { const { data, error } = await (q as Q); if (error) throw new Error(error.message); return (data ?? []) as unknown as Record<string, unknown>[]; };

/** Figures per public fund: received = incomes assigned to it, spent = its payments VERIFIED on the chain. */
async function fundFigures(db: PublicDb, orgId: string, fundRows: Record<string, unknown>[], needed: number, explorerTx: (sig: string) => string) {
  const ids = fundRows.map((f) => f.id as string);
  if (ids.length === 0) return { summaries: [] as PublicFundSummary[], payments: new Map<string, PublicPayment[]>() };
  const incomes = await rowsOf(db.from("incomes").select("fund_id, amount_units").in("fund_id", ids));
  const paid = await rowsOf(db.from("expenses").select("id, fund_id, amount_units, category, receipt_sha256, ai_extraction, created_at").eq("org_id", orgId).eq("status", "pagado").in("fund_id", ids));
  const proofs = paid.length ? await rowsOf(db.from("proposals").select("expense_id, execute_signature, verified_at").in("expense_id", paid.map((e) => e.id as string)).not("execute_signature", "is", null)) : [];
  const proof = new Map(proofs.filter((p) => p.verified_at).map((p) => [p.expense_id as string, p]));
  const payments = new Map<string, PublicPayment[]>(ids.map((id) => [id, []]));
  for (const e of paid) {
    const p = proof.get(e.id as string);
    if (!p) continue;
    const provider = (e.ai_extraction as { provider?: unknown } | null)?.provider;
    payments.get(e.fund_id as string)?.push({
      amountUnits: e.amount_units as string, category: (e.category as string | null) ?? null,
      provider: typeof provider === "string" && provider.trim() ? provider.trim().slice(0, 120) : null,
      receiptSha256: (e.receipt_sha256 as string | null) ?? null,
      signature: p.execute_signature as string, explorerUrl: explorerTx(p.execute_signature as string),
      requestedAt: e.created_at as string, verifiedAt: p.verified_at as string, needed,
    });
  }
  for (const list of payments.values()) list.sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));
  const summaries = fundRows.map((f): PublicFundSummary => ({
    id: f.id as string, name: f.name as string, description: (f.description as string | null) ?? null, budgetUnits: (f.budget_units as string | null) ?? null,
    receivedUnits: sumUnits(incomes.filter((i) => i.fund_id === f.id).map((i) => i.amount_units as string)).toString(),
    spentUnits: sumUnits((payments.get(f.id as string) ?? []).map((p) => p.amountUnits)).toString(),
    paymentCount: payments.get(f.id as string)?.length ?? 0,
  }));
  return { summaries, payments };
}

const FUND_COLS = "id, name, description, budget_units, created_at";

/** The profile with ONLY the funds marked public. Null for an unknown slug AND for a community whose profile is off. */
export async function loadPublicProfile(db: PublicDb, slug: string, explorerTx: (chain: "solana" | "stellar", signature: string) => string, supabaseUrl?: string): Promise<PublicProfile | null> {
  const org = await loadOrg(db, slug, supabaseUrl);
  if (!org) return null;
  const funds = (await rowsOf(db.from("funds").select(FUND_COLS).eq("org_id", org.orgId).eq("public_profile", "true"))).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const { summaries } = await fundFigures(db, org.orgId, funds, org.needed, (s) => explorerTx(org.header.chain, s));
  return { ...org.header, funds: summaries };
}

/** One public fund: figures, verified payments, photos and community-reported metrics. Null when the fund is not public (or not in this community). */
export async function loadPublicFund(db: PublicDb, slug: string, fundId: string, explorerTx: (chain: "solana" | "stellar", signature: string) => string, supabaseUrl?: string): Promise<PublicFund | null> {
  if (!UUID.test(fundId)) return null;
  const org = await loadOrg(db, slug, supabaseUrl);
  if (!org) return null;
  const funds = await rowsOf(db.from("funds").select(FUND_COLS).eq("org_id", org.orgId).eq("public_profile", "true").eq("id", fundId));
  if (funds.length === 0) return null;
  const { summaries, payments } = await fundFigures(db, org.orgId, funds, org.needed, (s) => explorerTx(org.header.chain, s));
  const photos = (await rowsOf(db.from("fund_photos").select("path, caption, created_at").eq("fund_id", fundId))).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const metrics = (await rowsOf(db.from("fund_metrics").select("position, value, label").eq("fund_id", fundId))).sort((a, b) => Number(a.position) - Number(b.position));
  return {
    ...org.header, fund: summaries[0], payments: payments.get(fundId) ?? [],
    photos: photos.flatMap((p) => { const url = photoUrlOf(supabaseUrl, p.path as string); return url ? [{ url, caption: (p.caption as string | null) ?? null }] : []; }),
    metrics: metrics.map((m) => ({ value: m.value as string, label: m.label as string })),
  };
}

/** A readable, unique-enough slug from the name: "Casa Común" -> "casa-comun-a1b2". Never empty, always valid. */
export function slugFor(name: string, random: () => string = () => Math.random().toString(36).slice(2, 6)): string {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36).replace(/-+$/, "");
  return `${base || "community"}-${random().replace(/[^a-z0-9]/g, "").slice(0, 4).padEnd(4, "0")}`;
}
