// Real Stellar TESTNET end to end: our treasury contract, a throwaway asset with its SAC, three admins, 2-of-3, verification.
// Opt-in (spends nothing of value, but needs network and takes a minute): RUN_STELLAR_INTEGRATION=1 STELLAR_WASM_HASH=<hash> pnpm vitest run src/chain/stellar
import { Asset, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { paymentReadiness } from "@/domain/readiness";
import type { TreasuryRef } from "../port";
import { DEFAULT_SOROBAN_RPC, TESTNET_PASSPHRASE, callOp, invoke, sacAddress, scAddress, scI128, server } from "./common";
import { KeypairStellarWallet } from "./keypairWallet";
import { StellarReader } from "./reader";
import { StellarSigner } from "./signer";

const run = process.env.RUN_STELLAR_INTEGRATION === "1" && !!process.env.STELLAR_WASM_HASH;
const D = { threshold: 2, members: 3 };

async function funded() {
  const kp = Keypair.random();
  const r = await fetch(`https://friendbot.stellar.org?addr=${kp.publicKey()}`);
  if (!r.ok) throw new Error(`friendbot ${r.status}`);
  return kp;
}

describe.skipIf(!run)("stellar testnet: 2-of-3 treasury with our contract", () => {
  it("bootstraps the team, pays with 2 approvals and verifies the payment on the chain", async () => {
    const cfg = { rpcUrl: DEFAULT_SOROBAN_RPC, wasmHash: process.env.STELLAR_WASM_HASH };
    const srv = server(cfg);
    const reader = new StellarReader(cfg);
    const signer = new StellarSigner(cfg);
    const [issuerKp, a, b, c, recipientKp] = await Promise.all([funded(), funded(), funded(), funded(), funded()]);
    const issuer = new KeypairStellarWallet(issuerKp);
    const [wa, wb, wc, wr] = [a, b, c, recipientKp].map((k) => new KeypairStellarWallet(k));

    // a throwaway asset (the real Circle USDC cannot be minted here) and its SAC
    const asset = new Asset("TESTU", issuerKp.publicKey());
    const assetId = `TESTU-${issuerKp.publicKey()}`;
    await invoke(srv, issuer, Operation.createStellarAssetContract({ asset }));
    const sac = sacAddress(assetId);
    // the recipient is a classic account: it needs a trustline
    const rs = await srv.getAccount(wr.address);
    const trust = new TransactionBuilder(rs, { fee: "100000", networkPassphrase: TESTNET_PASSPHRASE }).addOperation(Operation.changeTrust({ asset })).setTimeout(60).build();
    trust.sign(recipientKp);
    await srv.sendTransaction(trust);
    await new Promise((r) => setTimeout(r, 6000));

    // the creator starts alone at threshold 1 and the organization declares 2-of-3
    const t: TreasuryRef = await signer.createTreasury({ members: [wa.address], threshold: 1, asset: { code: "TESTU", id: assetId, decimals: 7 }, declared: D }, wa);
    expect(await reader.getTreasuryConfig(t.multisigRef)).toMatchObject({ members: [wa.address], threshold: 1 });

    // fund the treasury through the asset's SAC (deposits to a contract go by SAC, not a classic Payment)
    const dep = await invoke(srv, issuer, callOp(sac, "transfer", [scAddress(issuer.address), scAddress(t.treasuryAddress), scI128("5000000000")]));
    expect(await reader.getTreasuryBalance(t)).toBe("5000000000");
    let incoming = await reader.listIncomingTransfers(t);
    for (let i = 0; i < 6 && incoming.length === 0; i++) { await new Promise((r) => setTimeout(r, 3000)); incoming = await reader.listIncomingTransfers(t); } // the event index can lag a few seconds
    expect(incoming.some((x) => x.signature === dep.hash && x.amountUnits === "5000000000")).toBe(true);

    // payments are off with a lone admin: the contract itself refuses
    await expect(signer.createPaymentProposal(t, { to: wr.address, amountUnits: "10000000" }, wa)).rejects.toThrow();

    // team bootstrap: 2nd member keeps threshold 1; the last one brings the declared threshold
    await signer.addMember(t, { member: wb.address, declared: D }, wa);
    await expect(signer.addMember(t, { member: wc.address, declared: D }, wa)).rejects.toThrow(/declared threshold/);
    const full = await signer.addMember(t, { member: wc.address, newThreshold: 2, declared: D }, wb);
    expect(full.threshold).toBe(2);
    const cfgNow = await reader.getTreasuryConfig(t.multisigRef);
    expect(paymentReadiness(D, { threshold: cfgNow.threshold, members: cfgNow.members.length })).toEqual({ ready: true });

    // a payment: 1 approval is not enough, 2 are
    const memo = "ab".repeat(32);
    const req = { to: wr.address, amountUnits: "10000000", memo };
    const ref = await signer.createPaymentProposal(t, req, wa);
    expect(await reader.getProposalDetails(t, ref)).toMatchObject({ to: wr.address, amountUnits: "10000000", memo });
    await signer.approve(t, ref, wa);
    expect((await reader.getProposalState(t, ref)).status).toBe("activa");
    await expect(signer.execute(t, ref, wa)).rejects.toThrow();
    await signer.approve(t, ref, wb);
    expect(await reader.getProposalState(t, ref)).toMatchObject({ status: "aprobada", threshold: 2 });
    const { signature } = await signer.execute(t, ref, wc);
    const state = await reader.getProposalState(t, ref);
    expect(state).toMatchObject({ status: "ejecutada", executeSignature: signature });

    // verification by the transaction itself
    expect(await reader.verifyPayment(t, req, signature)).toMatchObject({ ok: true, paidUnits: "10000000", to: wr.address });
    expect((await reader.verifyPayment(t, { ...req, amountUnits: "10000001" }, signature)).ok).toBe(false);
    expect((await reader.verifyPayment(t, { ...req, to: wa.address }, signature)).ok).toBe(false);
    expect((await reader.verifyPayment(t, { ...req, memo: "cd".repeat(32) }, signature)).ok).toBe(false);
    expect(await reader.getTreasuryBalance(t)).toBe("4990000000");
  }, 600_000);
});

describe.skipIf(!run)("stellar testnet: contract v2 team rotation and emergency recovery", () => {
  it("replaces an admin by threshold, and the owner's recovery can be started and cancelled by an admin", async () => {
    const cfg = { rpcUrl: DEFAULT_SOROBAN_RPC, wasmHash: process.env.STELLAR_WASM_HASH };
    const reader = new StellarReader(cfg);
    const signer = new StellarSigner(cfg);
    const [a, b, c, n, x, y, z] = await Promise.all([funded(), funded(), funded(), funded(), funded(), funded(), funded()]);
    const [wa, wb, wc, wn] = [a, b, c, n].map((k) => new KeypairStellarWallet(k));
    const asset = { code: "USDC", id: "USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", decimals: 7 };
    const t = await signer.createTreasury({ members: [wa.address], threshold: 1, asset, declared: D }, wa);
    await signer.addMember(t, { member: wb.address, declared: D }, wa);
    await signer.addMember(t, { member: wc.address, newThreshold: 2, declared: D }, wa);
    const before = await reader.getTeamControl!(t.multisigRef);
    expect(before).toMatchObject({ version: 2, owner: wa.address, threshold: 2, recovery: null });

    // any admin (b) proposes to replace c by n; two approvals; execute
    const p = await signer.proposeReplace!(t, { old: wc.address, next: wn.address }, wb);
    await signer.approve(t, p, wa);
    await signer.approve(t, p, wb);
    await signer.execute(t, p, wa);
    const after = await reader.getTeamControl!(t.multisigRef);
    expect(after.members).toContain(wn.address);
    expect(after.members).not.toContain(wc.address);
    expect(after.proposals[0]).toMatchObject({ kind: "replace", status: "ejecutada", old: wc.address, to: wn.address });

    // emergency: only the owner starts it, any admin cancels it
    const team = [x, y, z].map((k) => k.publicKey());
    await expect(signer.startRecovery!(t, { admins: team, threshold: 2 }, wb)).rejects.toThrow();
    await signer.startRecovery!(t, { admins: team, threshold: 2 }, wa);
    const rec = (await reader.getTeamControl!(t.multisigRef)).recovery;
    expect(rec?.admins).toEqual(team);
    expect(rec!.readyAt).toBeGreaterThan(Date.now() / 1000 + 6 * 24 * 3600);
    await expect(signer.finishRecovery!(t, wa)).rejects.toThrow(); // too early
    await signer.cancelRecovery!(t, wn);
    expect((await reader.getTeamControl!(t.multisigRef)).recovery).toBeNull();
  }, 240_000);
});
