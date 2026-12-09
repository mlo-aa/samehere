import { NextResponse } from "next/server";
import { z } from "zod";
import { signedInByEmailLink } from "@/domain/invites";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseServer } from "@/lib/supabase/server";
import { getSessionAmr } from "@/server/invites";
import { errorResponse, readerFor } from "@/server/http";
import { resolveMyInvites, type ActivationStore, type MyInvite } from "@/server/adminActivation";

// The invited person asks "where do I stand?". The server takes the wallet they proved they control, checks the chain and, if the wallet is already a
// member of the shared account, makes them an admin. Everything is decided here: the browser sends nothing but the session.
const Body = z.object({ orgId: z.string().uuid().optional() });

export async function POST(request: Request) {
  try {
    const supabase = await createSupabaseServer();
    const admin = createSupabaseAdmin();
    if (!supabase || !admin) return NextResponse.json({ error: "Server is not configured" }, { status: 503 });
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
    if (!user.email_confirmed_at) return NextResponse.json({ error: "Confirm your email first", code: "invalid_email" }, { status: 403 });
    const orgId = Body.safeParse(await request.json().catch(() => null)).data?.orgId;
    const emailLinkSession = signedInByEmailLink(await getSessionAmr(supabase));

    const sol = readerFor("solana");
    const xlm = readerFor("stellar");
    const store: ActivationStore = {
      async invitesForEmail(email) {
        const { data } = await admin.from("admin_invites").select("id, org_id, wallet, added_on_chain_at, accepted_by, organizations!inner(multisig_ref, chain)").eq("email", email);
        return (data ?? []).map((r) => ({
          id: r.id as string, orgId: r.org_id as string, wallet: r.wallet as string | null, addedOnChain: !!r.added_on_chain_at, acceptedByUser: r.accepted_by === user.id,
          multisigRef: (r.organizations as unknown as { multisig_ref: string }).multisig_ref,
          chain: (r.organizations as unknown as { chain: "solana" | "stellar" }).chain,
        } satisfies MyInvite));
      },
      async walletOfUser(userId) {
        const { data } = await admin.from("user_wallets").select("wallet").eq("user_id", userId).maybeSingle();
        return (data?.wallet as string | undefined) ?? null;
      },
      async linkWallet(inviteId, wallet) {
        await admin.from("admin_invites").update({ wallet, wallet_linked_at: new Date().toISOString() }).eq("id", inviteId);
      },
      async activate(orgId, wallet) {
        const { error } = await admin.rpc("activate_invited_admin", { _user: user.id, _org: orgId, _wallet: wallet, _display_name: user.email!.split("@")[0].slice(0, 80) });
        if (error) throw new Error("Could not activate the admin");
      },
    };
    const statuses = await resolveMyInvites({ reader: (c) => (c === "stellar" ? xlm : sol), store }, { id: user.id, email: user.email }, { emailLinkSession, orgId });
    return NextResponse.json({ statuses });
  } catch (e) {
    return errorResponse(e);
  }
}
