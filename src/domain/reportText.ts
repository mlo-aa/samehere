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

type Tr = (key: string, vars?: Record<string, string | number>) => string;
const plain: Tr = (k, v) => (v ? k.replace(/\{(\w+)\}/g, (m, n: string) => String(v[n] ?? m)) : k);

/** Deterministic plain-language summary. It is NOT written by an AI and must never be labelled as if it were. `t` translates it (English by default). */
export function describeReport(f: SummaryFigures, t: Tr = plain): string {
  const parts = [
    f.paymentCount === 1
      ? t("This fund received {income} and has paid {paid} in 1 verified payment.", { income: fmt(f.incomeUnits, f), paid: fmt(f.paidUnits, f) })
      : t("This fund received {income} and has paid {paid} in {n} verified payments.", { income: fmt(f.incomeUnits, f), paid: fmt(f.paidUnits, f), n: f.paymentCount }),
    BigInt(f.pendingUnits) > 0n ? t("{amount} is reserved by open requests.", { amount: fmt(f.pendingUnits, f) }) : t("No money is reserved by open requests."),
    t("{amount} is still free.", { amount: fmt(f.freeUnits, f) }),
  ];
  const top = [...f.categories].filter((c) => BigInt(c.paidUnits) > 0n).sort((a, b) => (BigInt(b.paidUnits) > BigInt(a.paidUnits) ? 1 : -1))[0];
  if (top) parts.push(t("The largest spending category is {category} ({amount}).", { category: t(top.category), amount: fmt(top.paidUnits, f) }));
  return parts.join(" ");
}
