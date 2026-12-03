// Currency conversion for receipts that are not in the organization's asset (USDC). The rate is "USDC per 1 unit of the receipt currency".
import { parseDecimalToUnits } from "./money";

export interface FxQuote { from: string; rate: string; source: string; date: string }

const RATE_DECIMALS = 12;
/** Currencies that already are the asset (USD is treated 1:1 with USDC). */
export const isAssetCurrency = (currency: string, assetCode: string): boolean => {
  const c = currency.trim().toUpperCase();
  return c === assetCode.toUpperCase() || c === "USD";
};

/** `units` of the receipt currency (in the asset's decimals) times the rate, rounded half up. null when the rate is not a positive decimal. */
export function convertUnits(units: bigint, rate: string): bigint | null {
  let r: bigint;
  try { r = parseDecimalToUnits(rate.trim().replace(",", "."), RATE_DECIMALS); } catch { return null; }
  if (r <= 0n) return null;
  const scale = 10n ** BigInt(RATE_DECIMALS);
  return (units * r + scale / 2n) / scale;
}

/** open.er-api.com answers `{ result, time_last_update_utc, rates: { CRC: 512.3 } }` for base USD: 1 USD = rates[X] units of X. */
export function quoteFromErApi(payload: unknown, from: string): FxQuote | null {
  const p = payload as { result?: string; time_last_update_utc?: string; rates?: Record<string, unknown> } | null;
  const per = p?.rates?.[from];
  if (p?.result !== "success" || typeof per !== "number" || !Number.isFinite(per) || per <= 0) return null;
  const d = new Date(p.time_last_update_utc ?? "");
  if (Number.isNaN(d.getTime())) return null;
  return { from, rate: (1 / per).toPrecision(8).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""), source: "open.er-api.com", date: d.toISOString().slice(0, 10) };
}
