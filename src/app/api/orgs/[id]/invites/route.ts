import { NextResponse } from "next/server";
import { getAdminContext } from "@/server/context";
import { errorResponse } from "@/server/http";
import { inviteSchema } from "@/domain/invites";

// An admin (re-checked on the chain) invites an email as solicitante or lector. RLS also requires an admin of THIS org.
export async function POST(request: Request, ctx: RouteContext<"/api/orgs/[id]/invites">) {
  try {
    const { id } = await ctx.params;
    const parsed = inviteSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, { status: 400 });
    const { supabase, user } = await getAdminContext(id);
    const { error } = await supabase.from("pending_invites").insert({ org_id: id, email: parsed.data.email, role: parsed.data.role, invited_by: user.id });
    if (error?.code === "23505") return NextResponse.json({ error: "That email already has a pending invitation." }, { status: 409 });
    if (error) return NextResponse.json({ error: "Could not create the invitation." }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
