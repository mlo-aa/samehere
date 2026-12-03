// Creates and delivers the acceptance link of an invitation. Server only (service role).
import "server-only";
import { hashInviteToken, inviteLinkUrl, newInviteToken, type InviteLocale } from "@/domain/inviteLink";
import { sendInviteEmail, type EmailResult } from "./inviteEmail";

/** A fresh token for a new row: store `tokenHash` with the invitation, show `link` to the admin once. */
export function mintInviteLink(origin: string) {
  const token = newInviteToken();
  return { tokenHash: hashInviteToken(token), link: inviteLinkUrl(origin, token) };
}

export interface Delivery { link: string; emailed: EmailResult; org: string }

/** Emails the link (when a provider is configured) and returns what the admin UI needs to copy or share it. */
export async function deliverInvite(i: { to: string; org: string; link: string; locale: InviteLocale }): Promise<Delivery> {
  return { link: i.link, org: i.org, emailed: await sendInviteEmail(i) };
}

export const originOf = (request: Request): string => new URL(request.url).origin;
