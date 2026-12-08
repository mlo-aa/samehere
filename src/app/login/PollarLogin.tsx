"use client";

import dynamic from "next/dynamic";
import { pollarConfigured } from "@/chain/stellar/pollar/config";

// The Pollar SDK (and its styles) load only on the login page, and only when the app has a Pollar key.
const Bridge = dynamic(() => import("@/chain/stellar/pollar/PollarLoginBridge"), { ssr: false, loading: () => null });

/** One-step sign in: the email code of Pollar opens the wallet and the samehere session together. Renders nothing without a Pollar key. */
export default function PollarLogin() {
  if (!pollarConfigured) return null;
  return <Bridge />;
}
