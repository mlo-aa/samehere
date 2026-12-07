// Pollar keeps its session in localStorage (`pollar:<appId>:session`, `pollar:<appId>:dpopNonce`). It outlives our own sign-out, so the next
// person in the same browser would see the previous person's wallet as "ready". No SDK import here: it is safe to use from any screen.
const KEY = /^pollar:[^:]+:(session|dpopNonce)$/;

/** Removes Pollar's stored session. Returns the keys it removed. Never throws (storage can be blocked). */
export function forgetPollarSession(storage: Pick<Storage, "length" | "key" | "removeItem"> | null = typeof localStorage === "undefined" ? null : localStorage): string[] {
  const removed: string[] = [];
  try {
    if (!storage) return removed;
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i++) { const k = storage.key(i); if (k && KEY.test(k)) keys.push(k); }
    for (const k of keys) { storage.removeItem(k); removed.push(k); }
  } catch { /* storage blocked: nothing to forget */ }
  return removed;
}

/** True when a Pollar session for another email than the signed-in samehere person must be ignored. Unknown emails never match. */
export const pollarEmailMismatch = (pollarEmail: string | null, appEmail: string | null | undefined): boolean =>
  !!pollarEmail && !!appEmail && pollarEmail.trim().toLowerCase() !== appEmail.trim().toLowerCase();
