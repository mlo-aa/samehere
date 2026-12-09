// The last wallet steps, kept in memory for the diagnostics panel of PREVIEW builds (a phone has no DevTools). Never shown in production.
export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "";
const LIMIT = 30;
let lines: string[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
export const subscribeWalletLog = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getWalletLog = () => lines;
export const clearWalletLog = () => { lines = []; emit(); };

const clock = () => new Date().toISOString().slice(11, 19);
const show = (v: unknown) => { try { return typeof v === "string" ? v : JSON.stringify(v); } catch { return String(v); } };
/** One `[wallet]` line: to the console and (last 30) to the on-screen panel. Never put secrets or tokens in `data`. */
export function walletLog(message: string, data?: unknown, level: "info" | "error" = "info") {
  (level === "error" ? console.error : console.info)(`[wallet] ${message}`, ...(data === undefined ? [] : [data]));
  lines = [...lines, `${clock()} ${message}${data === undefined ? "" : ` ${show(data)}`}`].slice(-LIMIT);
  emit();
}
