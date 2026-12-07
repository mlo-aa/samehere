// Memory of the emailed-code step that SURVIVES the Cavos provider being remounted (the wallet watchdog and the one-time ghash restart both remount it):
// a fresh provider must never mail another code by itself, and must keep showing the last error. Module state is lost on a page reload, which is fine:
// a reload is the person starting over. Also the on-screen diagnostics (no DevTools on a phone) of the Cavos development environment.

export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "";
const LIMIT = 20;
let lines: string[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
export const subscribeRecoveryLog = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getRecoveryLog = () => lines;
export const clearRecoveryLog = () => { lines = []; emit(); };

const clock = () => new Date().toISOString().slice(11, 19);
const show = (v: unknown) => { try { return typeof v === "string" ? v : JSON.stringify(v); } catch { return String(v); } };
/** One `[cavos] recovery:` line: to the console and (last 20) to the on-screen panel. */
export function recoveryLog(message: string, data?: unknown, level: "info" | "error" = "info") {
  (level === "error" ? console.error : console.info)(`[cavos] recovery: ${message}`, ...(data === undefined ? [] : [data]));
  lines = [...lines, `${clock()} ${message}${data === undefined ? "" : ` ${show(data)}`}`].slice(-LIMIT);
  emit();
}

/** Everything an error carries, raw: name, message, code, HTTP status, body and the whole cause chain. */
export function rawError(e: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const chain: Record<string, unknown>[] = [];
  for (let cur: unknown = e, i = 0; cur && i < 5; i++) {
    if (typeof cur !== "object") { chain.push({ value: String(cur) }); break; }
    const o = cur as { name?: unknown; message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown; response?: { status?: unknown }; body?: unknown; data?: unknown; cause?: unknown };
    chain.push({ name: o.name, message: o.message, code: o.code, status: o.status ?? o.statusCode ?? o.response?.status, body: o.body ?? o.data });
    cur = o.cause;
  }
  out.chain = chain;
  return out;
}

export interface RecoveryMemo { userId: string; sent: boolean; error: string | null; detail: string | null; resendAt: number }
let memo: RecoveryMemo | null = null;
export const getMemo = (userId: string): RecoveryMemo | null => (memo && memo.userId === userId ? memo : null);
export const setMemo = (userId: string, patch: Partial<Omit<RecoveryMemo, "userId">>) => { memo = { sent: false, error: null, detail: null, resendAt: 0, ...(memo && memo.userId === userId ? memo : {}), ...patch, userId }; };
export const clearMemo = () => { memo = null; };
