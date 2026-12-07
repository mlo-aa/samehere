// Who is behind each wallet of a shared account, for screens that list the members read from the chain. A name comes from the person's member row
// (its wallet, or the wallet linked to their account); a wallet without one (a new admin who has not opened the app yet) takes the email of the
// invitation that carries it (admin_invites.wallet). Pure: the rows come from the caller.
export interface LabelRows {
  members: { display_name: string | null; wallet: string | null; user_id: string | null }[];
  userWallets: { user_id: string; wallet: string }[];
  invites: { wallet: string | null; email: string | null }[];
}

export function walletLabels(rows: LabelRows): Map<string, string> {
  const walletOf = new Map(rows.userWallets.map((w) => [w.user_id, w.wallet]));
  const out = new Map<string, string>();
  for (const i of rows.invites) if (i.wallet && i.email) out.set(i.wallet, i.email);
  for (const m of rows.members) {
    const w = m.wallet ?? (m.user_id ? walletOf.get(m.user_id) : undefined);
    if (w && m.display_name) out.set(w, m.display_name); // a real display name beats the email
  }
  return out;
}
