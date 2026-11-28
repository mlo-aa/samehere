// Money is always an integer in minimum units, stored as text and computed with BigInt.
export type Units = string;

const UNITS_RE = /^[0-9]+$/;

export function parseUnits(value: string): bigint {
  if (typeof value !== "string" || !UNITS_RE.test(value)) {
    throw new Error(`Invalid units "${String(value)}": expected a non-negative integer as text`);
  }
  return BigInt(value);
}

export function toUnits(value: bigint): Units {
  if (value < 0n) throw new Error("Units cannot be negative");
  return value.toString();
}

export function sumUnits(values: readonly Units[]): bigint {
  return values.reduce((acc, v) => acc + parseUnits(v), 0n);
}

/**
 * Display only ("1000000000", 6 -> "1000"). Never use the result for calculations. Accepts a leading "-" because
 * derived figures such as "free money" can be negative (e.g. an overcommitted fund); stored amounts never are,
 * and parseUnits stays strict for those.
 */
export function formatUnits(value: bigint | string, decimals: number): string {
  let v: bigint;
  if (typeof value === "bigint") v = value;
  else if (/^-?[0-9]+$/.test(value)) v = BigInt(value);
  else throw new Error(`Invalid units "${String(value)}": expected an integer as text`);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}

/** Parses a user-typed decimal amount ("1000.5", 6 -> 1000500000n). Rejects more fraction digits than `decimals`. */
export function parseDecimalToUnits(input: string, decimals: number): bigint {
  const m = /^([0-9]+)(?:\.([0-9]+))?$/.exec(input.trim());
  if (!m) throw new Error(`Invalid amount "${input}"`);
  const frac = m[2] ?? "";
  if (frac.length > decimals) throw new Error(`Too many decimals (max ${decimals})`);
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}
