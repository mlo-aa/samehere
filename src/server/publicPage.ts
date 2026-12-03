// The public transparency page of a community (/c/<slug>). Like the fund report it is built from an explicit allowlist: the queries ask
// only for the columns used below, so they cannot leak concepts, requester or member names, emails, payout addresses or receipt FILES.
// The receipt appears only as its SHA-256. Server only (service role).
import { logoUrlOf } from "@/domain/orgProfile";
import { sumUnits } from "@/domain/money";
import type { PublicDb } from "./publicReport";

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface PublicPayment {
  amountUnits: string; category: string | null; provider: string | null; receiptSha256: string | null;
  signature: string; explorerUrl: string; requestedAt: string; verifiedAt: string; needed: number;
}
export interface PublicPageData {
  slug: string; orgName: string; description: string | null; logoUrl: string | null;
  asset: { code: string; decimals: number }; chain: "solana" | "stellar";
  totals: { receivedUnits: string; paidUnits: string; availableUnits: string };
  payments: PublicPayment[]; // newest first
}

interface Q { eq(c: string, v: string): Q; in(c: string, v: string[]): Q; not(c: string, op: string, v: null): Q; maybeSingle(): PromiseLike<{ data: Record<string, unknown> | null; error: { message: string } | null }>; then: PromiseLike<{ data: Record<string, unknown>[] | null; error: { message: string } | null }>["then"] }

/** Null for an unknown slug AND for a community that did not turn its page on: the two look the same from outside. */
export async function loadPublicPage(db: PublicDb, slug: string, explorerTx: (chain: "solana" | "stellar", signature: string) => string, supabaseUrl?: string): Promise<PublicPageData | null> {
  if (!SLUG_RE.test(slug) || slug.length < 3 || slug.length > 48) return null;
  const rows = async (q: unknown) => { const { data, error } = await (q as Q); if (error) throw new Error(error.message); return data ?? []; };
  const { data: org, error } = await (db.from("organizations").select("id, name, description, logo_path, asset, chain, public_page, declared_threshold").eq("slug", slug) as unknown as Q).maybeSingle();
  if (error) throw new Error(error.message);
  if (!org || org.public_page !== true) return null;
  const asset = org.asset as { code?: string; decimals?: number } | undefined;
  if (!asset?.code || typeof asset.decimals !== "number") return null;
  const chain = org.chain === "stellar" ? "stellar" : "solana";
  const orgId = org.id as string;

  const incomes = await rows(db.from("incomes").select("amount_units").eq("org_id", orgId));
  const paid = await rows(db.from("expenses").select("id, amount_units, category, receipt_sha256, ai_extraction, created_at").eq("org_id", orgId).eq("status", "pagado"));
  const ids = paid.map((r) => r.id as string);
  const proofs = ids.length ? await rows(db.from("proposals").select("expense_id, execute_signature, verified_at").in("expense_id", ids).not("execute_signature", "is", null)) : [];
  const proof = new Map(proofs.filter((p) => p.verified_at).map((p) => [p.expense_id as string, p]));

  const payments: PublicPayment[] = paid.filter((e) => proof.has(e.id as string)).map((e) => {
    const p = proof.get(e.id as string)!;
    const provider = (e.ai_extraction as { provider?: unknown } | null)?.provider;
    return {
      amountUnits: e.amount_units as string, category: (e.category as string | null) ?? null,
      provider: typeof provider === "string" && provider.trim() ? provider.trim().slice(0, 120) : null,
      receiptSha256: (e.receipt_sha256 as string | null) ?? null,
      signature: p.execute_signature as string, explorerUrl: explorerTx(chain, p.execute_signature as string),
      requestedAt: e.created_at as string, verifiedAt: p.verified_at as string, needed: Number(org.declared_threshold) || 1,
    };
  }).sort((a, b) => b.verifiedAt.localeCompare(a.verifiedAt));

  const received = sumUnits(incomes.map((i) => i.amount_units as string));
  const spent = sumUnits(payments.map((p) => p.amountUnits));
  const available = received - spent;
  return {
    slug, orgName: org.name as string, description: (org.description as string | null) ?? null, logoUrl: logoUrlOf(supabaseUrl, org.logo_path as string | null),
    asset: { code: asset.code, decimals: asset.decimals }, chain,
    totals: { receivedUnits: received.toString(), paidUnits: spent.toString(), availableUnits: (available < 0n ? 0n : available).toString() },
    payments,
  };
}

/** A readable, unique-enough slug from the name: "Casa Común" -> "casa-comun-a1b2". Never empty, always valid. */
export function slugFor(name: string, random: () => string = () => Math.random().toString(36).slice(2, 6)): string {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36).replace(/-+$/, "");
  return `${base || "community"}-${random().replace(/[^a-z0-9]/g, "").slice(0, 4).padEnd(4, "0")}`;
}
