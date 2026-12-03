import { Suspense } from "react";
import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import { maskEmail } from "@/domain/inviteLink";
import { getT } from "@/i18n/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { findInviteByToken } from "@/server/inviteLookup";
import AcceptInvite from "./AcceptInvite";

export const metadata = { title: "Invitation", robots: { index: false, follow: false } };

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return <Suspense fallback={null}><Content params={props.params} /></Suspense>;
}

async function Content({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  const t = await getT();
  const admin = createSupabaseAdmin();
  const invite = admin ? await findInviteByToken(admin, token) : null;
  if (!invite) {
    return (
      <div className="page page-narrow">
        <EmptyState title={t("This invitation link is not valid anymore.")} action={<Link href="/login" className="btn btn-primary">{t("Sign in")}</Link>}>
          {t("It may have been replaced by a newer link or removed. Ask the person who invited you for a new one.")}
        </EmptyState>
      </div>
    );
  }
  const role = invite.kind === "admin" ? t("Admin") : invite.role === "lector" ? t("Reader") : t("Requester");
  return (
    <div className="page page-narrow">
      <div className="card card-pad flex flex-col gap-4 shadow-[var(--shadow-lift)]">
        <div>
          <div className="label">{t("Invitation")}</div>
          <h1 className="mt-2 text-[clamp(1.7rem,5vw,2.3rem)]">{t("You were invited to {org}", { org: invite.orgName })}</h1>
          <p className="hint mt-2">{t("Role: {role}", { role })}</p>
        </div>
        <AcceptInvite token={token} maskedEmail={maskEmail(invite.email)} />
      </div>
    </div>
  );
}
