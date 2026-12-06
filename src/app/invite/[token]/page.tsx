import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import EmptyState from "@/components/EmptyState";
import { maskEmail } from "@/domain/inviteLink";
import { getT } from "@/i18n/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { findAppInvite } from "@/server/appInvites";
import AcceptInvite from "./AcceptInvite";

export const metadata = { title: "Invitation", robots: { index: false, follow: false } };

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return <Suspense fallback={null}><Content params={props.params} /></Suspense>;
}

// [token] is the whole link token or just the 8-character code (typed on /invite): both resolve to the same invitation.
async function Content({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  await connection(); // the session is per request: never read it while prerendering
  const { token } = await params;
  const t = await getT();
  const admin = createSupabaseAdmin();
  const invite = admin ? await findAppInvite(admin, decodeURIComponent(token)) : null;
  if (!invite) {
    return (
      <div className="page page-narrow">
        <EmptyState title={t("This invitation is not valid anymore.")} action={<Link href="/invite" className="btn btn-primary">{t("I have a code")}</Link>}>
          {t("It may have been used, have expired (they last 7 days) or have been revoked. Ask the person who invited you for a new one.")}
        </EmptyState>
      </div>
    );
  }
  const supabase = await createSupabaseServer();
  const user = supabase ? (await supabase.auth.getUser()).data.user : null;
  const role = invite.role === "admin" ? t("Admin") : invite.role === "lector" ? t("Reader") : t("Requester");
  return (
    <div className="page page-narrow">
      <div className="card card-pad flex flex-col gap-4 shadow-[var(--shadow-lift)]">
        <div>
          <div className="label">{t("Invitation")}</div>
          <h1 className="mt-2 text-[clamp(1.7rem,5vw,2.3rem)]">{t("You were invited to {org}", { org: invite.orgName })}</h1>
          <p className="hint mt-2">{t("Role: {role}", { role })}</p>
        </div>
        <AcceptInvite input={decodeURIComponent(token)} lockedEmail={invite.email} maskedEmail={invite.email ? maskEmail(invite.email) : null} signedInAs={user?.email ?? null} />
      </div>
    </div>
  );
}
