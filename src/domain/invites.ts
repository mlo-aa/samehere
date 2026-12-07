import { z } from "zod";

export const inviteSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address."),
  role: z.enum(["solicitante", "lector"]), // never admin: admins are proven with a wallet signature
});

/** The admin's form: a role and, optionally, the one email address allowed to accept (an empty string means "anyone with the link"). */
export const appInviteSchema = z.object({
  role: z.enum(["solicitante", "lector"]),
  email: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email address.").optional()),
});

/**
 * (Legacy email flow, no longer used by the UI.) An invitation is claimed only when the person has just proved they control the mailbox. With "Confirm email" turned off in
 * Supabase, `email_confirmed_at` is set at sign-up and proves nothing, so the session itself must come from an email link: the
 * JWT's `amr` claim lists how the user authenticated, and "otp" or "magiclink" mean they opened a link sent to their address.
 * A password login never qualifies.
 */
export function signedInByEmailLink(amr: unknown): boolean {
  return Array.isArray(amr) && amr.some((a) => {
    const method = typeof a === "string" ? a : (a as { method?: unknown } | null)?.method;
    return method === "otp" || method === "magiclink";
  });
}

export const canClaimInvites = (i: { emailConfirmedAt?: string | null; amr: unknown }): boolean => !!i.emailConfirmedAt && signedInByEmailLink(i.amr);
