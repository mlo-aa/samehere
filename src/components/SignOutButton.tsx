"use client";

import { forgetPollarSession } from "@/chain/stellar/pollar/pollarSession";
import { useWallet } from "@/chain/stellar/pollar/PollarWallet";

/** Signs out of samehere AND of the wallet service (Pollar's own logout, then its session keys in this browser), so the next person never sees the previous wallet. */
export default function SignOutButton({ label, className }: { label: string; className: string }) {
  const wallet = useWallet();
  return (
    <form action="/auth/signout" method="post" onSubmit={() => { wallet.logout(); forgetPollarSession(); }}>
      <button className={className}>{label}</button>
    </form>
  );
}
