// "You were invited to a new space on samehere" email with the acceptance link. Sent through Resend's HTTP API; Supabase Auth cannot
// send a custom message with our own link. Off unless BOTH env vars exist, so no environment is ever blocked by it. Never import from client code.
import "server-only";
import { inviteMessage, type InviteLocale } from "@/domain/inviteLink";

export type EmailResult = "sent" | "disabled" | "failed";
export const inviteEmailEnabled = (env: NodeJS.ProcessEnv = process.env): boolean => !!env.RESEND_API_KEY && !!env.INVITE_EMAIL_FROM;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

export async function sendInviteEmail(i: { to: string; org: string; link: string; locale: InviteLocale }, fetcher: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env): Promise<EmailResult> {
  if (!inviteEmailEnabled(env)) return "disabled";
  const es = i.locale === "es";
  const subject = es ? "Te invitaron a un nuevo espacio en samehere" : "You were invited to a new space on samehere";
  const cta = es ? "Aceptar invitación" : "Accept invitation";
  const html = `<p>${esc(inviteMessage(i.locale, i.org, "").replace(/:\s*$/, "."))}</p><p><a href="${esc(i.link)}">${cta}</a></p><p>${esc(i.link)}</p>`;
  try {
    const res = await fetcher("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({ from: env.INVITE_EMAIL_FROM, to: [i.to], subject, html, text: inviteMessage(i.locale, i.org, i.link) }),
    });
    return res.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}
