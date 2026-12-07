// Diagnostics of the passkey wallet: what each step did and the raw error behind it (no DevTools on a phone). The panel that shows them is
// preview/development only; the lines also go to the console. Never put secrets here: only step names, ids and error text.
export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "";
/** Raw errors on screen: every non-production build and Vercel previews. Never in production. */
export const walletDebugEnabled = (): boolean => process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEPLOY_ENV === "preview";

const LIMIT = 30;
let lines: string[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
export const subscribeWalletLog = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getWalletLog = () => lines;
export const clearWalletLog = () => { lines = []; emit(); };

const clock = () => new Date().toISOString().slice(11, 19);
const show = (v: unknown) => { try { return typeof v === "string" ? v : JSON.stringify(v); } catch { return String(v); } };
export function walletLog(message: string, data?: unknown, level: "info" | "error" = "info") {
  (level === "error" ? console.error : console.info)(`[wallet] ${message}`, ...(data === undefined ? [] : [data]));
  lines = [...lines, `${clock()} ${message}${data === undefined ? "" : ` ${show(data)}`}`].slice(-LIMIT);
  emit();
}

/** Everything an error carries, raw: name, message, code and the whole cause chain. */
export function rawError(e: unknown): Record<string, unknown> {
  const chain: Record<string, unknown>[] = [];
  for (let cur: unknown = e, i = 0; cur && i < 5; i++) {
    if (typeof cur !== "object") { chain.push({ value: String(cur) }); break; }
    const o = cur as { name?: unknown; message?: unknown; code?: unknown; status?: unknown; cause?: unknown };
    chain.push({ name: o.name, message: o.message, code: o.code, status: o.status });
    cur = o.cause;
  }
  return { chain };
}
export const errorLine = (e: unknown): string => {
  const first = (rawError(e).chain as { name?: unknown; message?: unknown; code?: unknown }[])[0] ?? {};
  return [first.name, first.code, first.message].filter(Boolean).join(": ") || String(e);
};
