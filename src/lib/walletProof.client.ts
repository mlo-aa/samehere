import type { WalletPort } from "@/chain/port";

/** Asks the server for a one-time challenge, has the wallet sign it, and returns what the API needs. */
export async function proveWallet(wallet: WalletPort, purpose: "register-organization" | "claim-admin", chain: "solana" | "stellar" = "solana") {
  const res = await fetch("/api/wallet/challenge", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: wallet.address, purpose, chain }),
  });
  const body = (await res.json()) as { nonce?: string; message?: string; error?: string };
  if (!res.ok || !body.nonce || !body.message) throw new Error(body.error ?? "Could not get a challenge from the server");
  const signature = await wallet.signMessage(new TextEncoder().encode(body.message));
  let bin = "";
  signature.forEach((b) => { bin += String.fromCharCode(b); });
  return { nonce: body.nonce, signature: btoa(bin) };
}
