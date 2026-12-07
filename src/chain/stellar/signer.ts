import { Address, Asset, Keypair, Operation, StrKey, hash, xdr } from "@stellar/stellar-sdk";
import { assertTeamChange } from "@/domain/readiness";
import type { AssetRef, ChainSigner, PaymentRequest, ProposalRef, TreasuryRef, WalletPort } from "../port";
import {
  TESTNET_PASSPHRASE, callOp, fromScVal, invoke, isStellarAddress, parseAssetId, sacAddress, scAddress, scI128, scMemo, scOptionU32, scU32, scU64, server, type StellarConfig,
} from "./common";
import { StellarReader } from "./reader";

export class StellarSigner implements ChainSigner {
  readonly chain = "stellar" as const;
  private readonly srv;
  private readonly reader: StellarReader;
  constructor(private readonly cfg: StellarConfig) { this.srv = server(cfg); this.reader = new StellarReader(cfg); }

  /**
   * Creates the treasury: deploys a new instance of the uploaded treasury WASM and initializes it. Two transactions signed by the
   * creator (create, then initialize). The creator is a passkey wallet (C…): the sponsor deploys the empty contract and the wallet initializes it.
   */
  async createTreasury(input: { members: string[]; threshold: number; asset: AssetRef; declared?: { threshold: number; members: number } }, wallet: WalletPort): Promise<TreasuryRef> {
    const { members, threshold, asset } = input;
    const declared = input.declared ?? { threshold: 2, members: 3 };
    if (!this.cfg.wasmHash || !/^[0-9a-f]{64}$/.test(this.cfg.wasmHash)) throw new Error("The treasury contract is not configured (NEXT_PUBLIC_STELLAR_TREASURY_WASM_HASH)");
    if (members.length < 1 || new Set(members).size !== members.length) throw new Error("Members must be unique and non-empty");
    if (members[0] !== wallet.address) throw new Error("The first member must be the creator's own wallet");
    if (!members.every(isStellarAddress)) throw new Error("Stellar admins must be G (account) or C (passkey wallet) addresses");
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > members.length) throw new Error(`Threshold must be an integer between 1 and ${members.length}`);
    parseAssetId(asset.id);
    let contractId: string;
    if (wallet.deployTreasury) contractId = await wallet.deployTreasury(); // passkey wallet: the sponsor deploys it, the wallet initializes it
    else {
      const salt = Buffer.from(Keypair.random().rawPublicKey());
      const created = await invoke(this.srv, wallet, Operation.createCustomContract({ address: new Address(wallet.address), wasmHash: Buffer.from(this.cfg.wasmHash, "hex"), salt }));
      contractId = created.returnValue ? Address.fromScVal(created.returnValue).toString() : "";
    }
    if (!StrKey.isValidContract(contractId)) throw new Error("The contract was created but its address could not be read");
    await invoke(this.srv, wallet, callOp(contractId, "initialize", [
      xdr.ScVal.scvVec(members.map(scAddress)), scU32(threshold), scAddress(sacAddress(asset.id)), scU32(declared.threshold), scU32(declared.members),
    ]));
    return { chain: "stellar", multisigRef: contractId, treasuryAddress: contractId, asset, threshold, members: [...members] };
  }

  async createPaymentProposal(t: TreasuryRef, req: PaymentRequest, wallet: WalletPort): Promise<ProposalRef> {
    if (!/^[1-9][0-9]*$/.test(req.amountUnits)) throw new Error(`Invalid amount "${req.amountUnits}"`);
    if (!isStellarAddress(req.to)) throw new Error(`Invalid recipient address ${req.to}`);
    const r = await invoke(this.srv, wallet, callOp(t.treasuryAddress, "propose", [scAddress(wallet.address), scAddress(req.to), scI128(req.amountUnits), scMemo(req.memo)]));
    const id = r.returnValue ? fromScVal(r.returnValue) : null;
    if (typeof id !== "bigint") throw new Error("The proposal was created but its number could not be read");
    return { chainRef: id.toString(), payload: { memo: req.memo } };
  }

  private async vote(method: "approve" | "reject", t: TreasuryRef, p: ProposalRef, wallet: WalletPort) {
    await invoke(this.srv, wallet, callOp(t.treasuryAddress, method, [scAddress(wallet.address), scU64(p.chainRef)]));
  }
  approve(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> { return this.vote("approve", t, p, wallet); }
  reject(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> { return this.vote("reject", t, p, wallet); }

  async execute(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<{ signature: string }> {
    const r = await invoke(this.srv, wallet, callOp(t.treasuryAddress, "execute", [scAddress(wallet.address), scU64(p.chainRef)]));
    return { signature: r.hash };
  }

  async proposeReplace(t: TreasuryRef, input: { old: string; next: string }, wallet: WalletPort): Promise<ProposalRef> {
    if (!isStellarAddress(input.next)) throw new Error(`Invalid member address ${input.next}`);
    const cur = await this.reader.getTreasuryConfig(t.treasuryAddress);
    if (!cur.members.includes(wallet.address)) throw new Error("Your wallet is not a member of this shared account");
    if (!cur.members.includes(input.old)) throw new Error("That wallet is not an admin of this shared account");
    if (cur.members.includes(input.next)) throw new Error("That wallet is already a member");
    const r = await invoke(this.srv, wallet, callOp(t.treasuryAddress, "propose_replace", [scAddress(wallet.address), scAddress(input.old), scAddress(input.next)]));
    const id = r.returnValue ? fromScVal(r.returnValue) : null;
    if (typeof id !== "bigint") throw new Error("The proposal was created but its number could not be read");
    return { chainRef: id.toString() };
  }

  async proposeUpgrade(t: TreasuryRef, wasmHash: string, wallet: WalletPort): Promise<ProposalRef> {
    if (!/^[0-9a-f]{64}$/.test(wasmHash)) throw new Error("The contract code hash must be 64 hex characters");
    const r = await invoke(this.srv, wallet, callOp(t.treasuryAddress, "propose_upgrade", [scAddress(wallet.address), xdr.ScVal.scvBytes(Buffer.from(wasmHash, "hex"))]));
    const id = r.returnValue ? fromScVal(r.returnValue) : null;
    if (typeof id !== "bigint") throw new Error("The proposal was created but its number could not be read");
    return { chainRef: id.toString() };
  }

  async startRecovery(t: TreasuryRef, input: { admins: string[]; threshold: number }, wallet: WalletPort): Promise<void> {
    if (new Set(input.admins).size !== input.admins.length || !input.admins.every(isStellarAddress)) throw new Error("The recovery team must be unique Stellar addresses");
    await invoke(this.srv, wallet, callOp(t.treasuryAddress, "start_recovery", [scAddress(wallet.address), xdr.ScVal.scvVec(input.admins.map(scAddress)), scU32(input.threshold)]));
  }
  async cancelRecovery(t: TreasuryRef, wallet: WalletPort): Promise<void> { await invoke(this.srv, wallet, callOp(t.treasuryAddress, "cancel_recovery", [scAddress(wallet.address)])); }
  async finishRecovery(t: TreasuryRef, wallet: WalletPort): Promise<void> { await invoke(this.srv, wallet, callOp(t.treasuryAddress, "finish_recovery", [scAddress(wallet.address)])); }

  async addMember(t: TreasuryRef, input: { member?: string; newThreshold?: number; declared: { threshold: number; members: number } }, wallet: WalletPort): Promise<{ members: string[]; threshold: number }> {
    const cur = await this.reader.getTreasuryConfig(t.treasuryAddress);
    if (cur.threshold !== 1) throw new Error("The shared account already asks for more than one approval: changing the team needs the team's approvals");
    if (!cur.members.includes(wallet.address)) throw new Error("Your wallet is not a member of this shared account");
    if (input.member !== undefined && !isStellarAddress(input.member)) throw new Error(`Invalid member address ${input.member}`);
    if (input.member && cur.members.includes(input.member)) throw new Error("That wallet is already a member");
    assertTeamChange(input.declared, { members: cur.members.length, threshold: cur.threshold }, input);
    if (input.member !== undefined) {
      await invoke(this.srv, wallet, callOp(t.treasuryAddress, "add_member", [scAddress(wallet.address), scAddress(input.member), scOptionU32(input.newThreshold)]));
    } else if (input.newThreshold !== undefined) {
      await invoke(this.srv, wallet, callOp(t.treasuryAddress, "set_threshold", [scAddress(wallet.address), scU32(input.newThreshold)]));
    } else throw new Error("Nothing to change");
    const done = await this.reader.getTreasuryConfig(t.treasuryAddress);
    return { members: done.members, threshold: done.threshold };
  }
}

export { Asset, hash, TESTNET_PASSPHRASE };
