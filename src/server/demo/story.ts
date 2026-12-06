// The guide story of the demo, with every figure each screen must show. The README quotes these strings and a
// test fails if the code and the README ever disagree. All names are fictional: no real person, company or email.
import { checkLiquidity } from "@/domain/liquidity";
import { fundSummary } from "@/domain/liquidity";
import { formatUnits } from "@/domain/money";
import { buildFundReport } from "@/domain/report";
import { describeReport, summaryFigures } from "@/domain/reportText";
import { receiptSha256 } from "@/domain/receipt";
import { buildDemoReceiptPdf } from "./receiptPdf";

export const DEMO_MARKER = "(demo)";
export const STORY = {
  org: "Orbit Community (demo)",
  sponsor: "Acme Sponsor (demo)",
  fund: "Community Event (demo)",
  requester: "Requester (demo)",
  concept: "Venue for the community event (demo)",
  provider: "Venue Demo SA",
  category: "venue",
  receiptDate: "2026-01-15",
  invoiceNo: "DEMO-0001",
  incomeUnits: "30000000000", // The sponsor pays 3000 USDC (7 decimals, like every Stellar asset)
  requestUnits: "10000000000", // the requester asks for 1000
  decimals: 7,
  asset: { code: "USDC", decimals: 7 },
  members: [
    { key: "admin-a", name: "Admin A (demo)" },
    { key: "admin-b", name: "Admin B (demo)" }, // the one the demo user is shown as
    { key: "admin-c", name: "Admin C (demo)" },
  ],
} as const;

export const usdc = (units: string | bigint) => `${formatUnits(units, STORY.decimals)} ${STORY.asset.code}`;

export const demoReceiptPdf = () => buildDemoReceiptPdf({ provider: STORY.provider, concept: STORY.concept, amountText: usdc(STORY.requestUnits), date: STORY.receiptDate, invoiceNo: STORY.invoiceNo });
export const DEMO_RECEIPT_SHA256 = () => receiptSha256(demoReceiptPdf());

/** What each screen of the demo shows, computed from the story with the same domain code the app uses. */
export function demoScreens() {
  const FUND = "fund";
  const open = [{ fundId: FUND, status: "solicitado" as const, amountUnits: STORY.requestUnits }];
  const none: never[] = [];
  const assigned = [{ fundId: FUND, amountUnits: STORY.incomeUnits }];
  const unassigned = [{ fundId: null, amountUnits: STORY.incomeUnits }];

  const before = fundSummary(unassigned, open, FUND);
  const blocked = checkLiquidity({ fundId: FUND, incomes: unassigned, expenses: open, balanceUnits: STORY.incomeUnits, reserveUnits: "0" });
  const after = fundSummary(assigned, open, FUND);
  const allowed = checkLiquidity({ fundId: FUND, incomes: assigned, expenses: open, balanceUnits: STORY.incomeUnits, reserveUnits: "0" });
  const paidExp = [{ fundId: FUND, status: "pagado" as const, amountUnits: STORY.requestUnits }];
  const done = fundSummary(assigned, paidExp, FUND);

  const report = buildFundReport({
    fundId: FUND,
    incomes: [{ id: "i1", fundId: FUND, amountUnits: STORY.incomeUnits, chainSignature: "s" }],
    expenses: [{ id: "e1", fundId: FUND, concept: STORY.concept, amountUnits: STORY.requestUnits, status: "pagado", category: STORY.category, receiptSha256: null }],
    payments: [{ expenseId: "e1", signature: "p", verifiedAt: "2026-01-01T00:00:00Z" }],
  });
  void none;
  return {
    incomeDetected: usdc(STORY.incomeUnits),
    fundBeforeAssign: { assigned: usdc(before.budget), paid: usdc(before.paid), reserved: usdc(before.open), free: usdc(before.free) },
    proposeBlocked: { allowed: blocked.allowed, message: "Not enough free money in this fund", hint: `(free after this request: ${usdc(blocked.fundFree)})` },
    fundAfterAssign: { assigned: usdc(after.budget), paid: usdc(after.paid), reserved: usdc(after.open), free: usdc(after.free), proposeAllowed: allowed.allowed },
    fundAfterPaid: { assigned: usdc(done.budget), paid: usdc(done.paid), reserved: usdc(done.open), free: usdc(done.free) },
    vaultAfterPayment: usdc(BigInt(STORY.incomeUnits) - BigInt(STORY.requestUnits)),
    publicReport: {
      received: usdc(report.totalIncomeUnits), paid: usdc(report.paidUnits), reserved: usdc(report.pendingUnits), balance: usdc(report.balanceUnits), free: usdc(report.freeUnits),
      summary: describeReport(summaryFigures(report, STORY.asset)),
    },
  };
}
