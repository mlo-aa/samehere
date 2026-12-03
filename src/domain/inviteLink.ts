// Acceptance links for invitations. Pure helpers: the token is random and only its SHA-256 is stored, so a leaked table never leaks links.
import { createHash, randomBytes } from "node:crypto";

export const newInviteToken = (): string => randomBytes(32).toString("base64url");
export const hashInviteToken = (token: string): string => createHash("sha256").update(token).digest("hex");
/** Tokens are 43 base64url chars; anything else is rejected before touching the database. */
export const isInviteToken = (v: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(v);

export const inviteLinkUrl = (origin: string, token: string): string => `${origin.replace(/\/+$/, "")}/invite/${token}`;

export type InviteLocale = "en" | "es";
export const inviteMessage = (locale: InviteLocale, org: string, link: string): string =>
  locale === "es" ? `Te invitaron a ${org} en samehere: ${link}` : `You were invited to ${org} on samehere: ${link}`;

/** wa.me share link with the message already written (works on phone and WhatsApp Web). */
export const whatsappShareUrl = (locale: InviteLocale, org: string, link: string): string =>
  `https://wa.me/?text=${encodeURIComponent(inviteMessage(locale, org, link))}`;

/** "ana.perez@gmail.com" -> "a***@gmail.com": enough to recognise the mailbox without handing it to whoever holds the link. */
export const maskEmail = (email: string): string => {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
};
