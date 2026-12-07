"use client";

import { forgetPollarSession } from "@/chain/solana/pollarSession";

/** Signs out of samehere AND forgets the wallet service's session kept in this browser, so the next person never sees the previous wallet. */
export default function SignOutButton({ label, className }: { label: string; className: string }) {
  return (
    <form action="/auth/signout" method="post" onSubmit={() => { forgetPollarSession(); }}>
      <button className={className}>{label}</button>
    </form>
  );
}
