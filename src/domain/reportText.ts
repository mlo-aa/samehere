import { formatUnits } from "./money";
import type { FundReport } from "./report";

/** Only numbers: this is the whole input an AI summarizer ever gets (no names, no concepts, no addresses). */
export interface SummaryFigures {
  assetCode: string;
  decimals: number;
  incomeUnits: string;
  paidUnits: string;
  pendingUnits: string;
  balanceUnits: string;
  freeUnits: string;
  paymentCount: number;
  categories: { category: string; paidUnits: string; pendingUnits: string }[];
}

export function summaryFigures(r: FundReport, asset: { code: string; decimals: number }): SummaryFigures {
  return {
    assetCode: asset.code, decimals: asset.decimals, incomeUnits: r.totalIncomeUnits, paidUnits: r.paidUnits, pendingUnits: r.pendingUnits,
    balanceUnits: r.balanceUnits, freeUnits: r.freeUnits, paymentCount: r.payments.length,
    categories: r.expensesByCategory.map((c) => ({ category: c.category, paidUnits: c.paidUnits, pendingUnits: c.pendingUnits })),
  };
}

/** The same figures as text, formatted the way a person reads them. */
export const fmt = (units: string, f: Pick<SummaryFigures, "decimals" | "assetCode">) => `${formatUnits(units, f.decimals)} ${f.assetCode} (devnet)`;

/** Deterministic plain-language summary. It is NOT written by an AI and must never be labelled as if it were. */
export function describeReport(f: SummaryFigures): string {
  const parts = [
    `This fund received ${fmt(f.incomeUnits, f)} and has paid ${fmt(f.paidUnits, f)} in ${f.paymentCount} verified payment${f.paymentCount === 1 ? "" : "s"}.`,
    BigInt(f.pendingUnits) > 0n ? `${fmt(f.pendingUnits, f)} is reserved by open requests.` : "No money is reserved by open requests.",
    `${fmt(f.freeUnits, f)} is still free.`,
  ];
  const top = [...f.categories].filter((c) => BigInt(c.paidUnits) > 0n).sort((a, b) => (BigInt(b.paidUnits) > BigInt(a.paidUnits) ? 1 : -1))[0];
  if (top) parts.push(`The largest spending category is ${top.category} (${fmt(top.paidUnits, f)}).`);
  return parts.join(" ");
}
