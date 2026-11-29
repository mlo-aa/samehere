import * as multisig from "@sqds/multisig";
import { Connection, Keypair, SystemProgram, TransactionMessage } from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { assertTeamChange } from "@/domain/readiness";
import type { AssetRef, ChainSigner, PaymentRequest, ProposalRef, TreasuryRef, WalletPort } from "../port";
import { SQUADS_PROGRAM_ID, VAULT_SOL_RESERVE_LAMPORTS, memoInstruction, pk, signAndSend, toTransactionIndex } from "./common";

const { Permissions } = multisig.types;

export class SolanaSigner implements ChainSigner {
  readonly chain = "solana" as const;
  constructor(private readonly connection: Connection) {}

  async createTreasury(input: { members: string[]; threshold: number; asset: AssetRef }, wallet: WalletPort): Promise<TreasuryRef> {
    const { members, threshold, asset } = input;
    if (members.length < 1 || new Set(members).size !== members.length) throw new Error("Members must be unique and non-empty");
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > members.length) {
      throw new Error(`Threshold must be an integer between 1 and ${members.length}`);
    }
    const memberKeys = members.map((m) => pk(m, "member address"));
    const mint = pk(asset.id, "mint");
    const creator = pk(wallet.address, "wallet");

    const createKey = Keypair.generate();
    const [multisigPda] = multisig.getMultisigPda({ createKey: createKey.publicKey });
    const [vault] = multisig.getVaultPda({ multisigPda, index: 0 });
    const [programConfigPda] = multisig.getProgramConfigPda({});
    const programConfig = await multisig.accounts.ProgramConfig.fromAccountAddress(this.connection, programConfigPda);

    await signAndSend(
      this.connection, wallet,
      [
        multisig.instructions.multisigCreateV2({
          treasury: programConfig.treasury, creator, multisigPda, configAuthority: null, threshold,
          members: memberKeys.map((key) => ({ key, permissions: Permissions.all() })),
          timeLock: 0, createKey: createKey.publicKey, rentCollector: null,
        }),
        // The vault is a PDA: its token account needs an off-curve owner (handled by the `true` flag below).
        createAssociatedTokenAccountIdempotentInstruction(creator, getAssociatedTokenAddressSync(mint, vault, true), vault, mint),
        SystemProgram.transfer({ fromPubkey: creator, toPubkey: vault, lamports: VAULT_SOL_RESERVE_LAMPORTS }),
      ],
      [createKey],
    );
    return {
      chain: "solana", multisigRef: multisigPda.toBase58(), treasuryAddress: vault.toBase58(),
      asset, threshold, members: [...members],
    };
  }

  async createPaymentProposal(t: TreasuryRef, req: PaymentRequest, wallet: WalletPort): Promise<ProposalRef> {
    if (!/^[1-9][0-9]*$/.test(req.amountUnits)) throw new Error(`Invalid amount "${req.amountUnits}"`);
    const multisigPda = pk(t.multisigRef, "multisig");
    const vault = pk(t.treasuryAddress, "vault");
    const mint = pk(t.asset.id, "mint");
    const to = pk(req.to, "recipient");
    const creator = pk(wallet.address, "wallet");

    const ms = await multisig.accounts.Multisig.fromAccountAddress(this.connection, multisigPda);
    const index = multisig.utils.toBigInt(ms.transactionIndex) + 1n;
    const vaultAta = getAssociatedTokenAddressSync(mint, vault, true);
    const toAta = getAssociatedTokenAddressSync(mint, to);

    const inner = [
      // The recipient may have no token account: the vault creates it inside the transaction.
      createAssociatedTokenAccountIdempotentInstruction(vault, toAta, to, mint),
      createTransferCheckedInstruction(vaultAta, mint, toAta, vault, BigInt(req.amountUnits), t.asset.decimals, [], TOKEN_PROGRAM_ID),
      // Memo inside the vault transaction: it is logged when executed, so verifyPayment can read it back
      // from the execute signature (the memo arg of vaultTransactionCreate only lives in the create tx).
      ...(req.memo ? [memoInstruction(req.memo)] : []),
    ];
    const message = new TransactionMessage({
      payerKey: vault, recentBlockhash: (await this.connection.getLatestBlockhash("confirmed")).blockhash, instructions: inner,
    });
    await signAndSend(this.connection, wallet, [
      multisig.instructions.vaultTransactionCreate({
        multisigPda, transactionIndex: index, creator, vaultIndex: 0, ephemeralSigners: 0, transactionMessage: message, memo: req.memo,
      }),
      multisig.instructions.proposalCreate({ multisigPda, creator, transactionIndex: index }),
    ]);
    return { chainRef: index.toString(), payload: { memo: req.memo } };
  }

  async addMember(t: TreasuryRef, input: { member?: string; newThreshold?: number; declared: { threshold: number; members: number } }, wallet: WalletPort): Promise<{ members: string[]; threshold: number }> {
    const multisigPda = pk(t.multisigRef, "multisig");
    const signer = pk(wallet.address, "wallet");
    const newKey = input.member === undefined ? null : pk(input.member, "member address");
    const ms = await multisig.accounts.Multisig.fromAccountAddress(this.connection, multisigPda);
    // Squads asks the team to approve any change to it. A single member can do it alone ONLY while the threshold is 1: that is the
    // bootstrap state this method exists for. Above 1 it must go through the team's approvals, so it is refused here.
    if (ms.threshold !== 1) throw new Error("The shared account already asks for more than one approval: changing the team needs the team's approvals");
    if (!ms.members.some((m) => m.key.equals(signer))) throw new Error("Your wallet is not a member of this shared account");
    if (newKey && ms.members.some((m) => m.key.equals(newKey))) throw new Error("That wallet is already a member");
    // The declared team is checked against what the CHAIN says right now (not against the plan the caller prepared earlier).
    assertTeamChange(input.declared, { members: ms.members.length, threshold: ms.threshold }, input);
    const after = ms.members.length + (newKey ? 1 : 0);
    const threshold = input.newThreshold ?? ms.threshold;
    if (!Number.isInteger(threshold) || threshold < 1 || threshold > after) throw new Error(`Threshold must be an integer between 1 and ${after}`);

    const index = multisig.utils.toBigInt(ms.transactionIndex) + 1n;
    const actions: multisig.types.ConfigAction[] = [];
    if (newKey) actions.push({ __kind: "AddMember", newMember: { key: newKey, permissions: Permissions.all() } });
    if (threshold !== ms.threshold) actions.push({ __kind: "ChangeThreshold", newThreshold: threshold });
    if (actions.length === 0) throw new Error("Nothing to change");
    // One transaction: create the config change, propose it, approve it (the only vote needed at threshold 1) and execute it.
    await signAndSend(this.connection, wallet, [
      multisig.instructions.configTransactionCreate({ multisigPda, transactionIndex: index, creator: signer, rentPayer: signer, actions }),
      multisig.instructions.proposalCreate({ multisigPda, creator: signer, rentPayer: signer, transactionIndex: index }),
      multisig.instructions.proposalApprove({ multisigPda, member: signer, transactionIndex: index }),
      multisig.instructions.configTransactionExecute({ multisigPda, transactionIndex: index, member: signer, rentPayer: signer }),
    ]);
    const done = await multisig.accounts.Multisig.fromAccountAddress(this.connection, multisigPda);
    return { members: done.members.map((m) => m.key.toBase58()), threshold: done.threshold };
  }

  async approve(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> {
    await signAndSend(this.connection, wallet, [
      multisig.instructions.proposalApprove({
        multisigPda: pk(t.multisigRef, "multisig"), transactionIndex: toTransactionIndex(p.chainRef), member: pk(wallet.address, "wallet"),
      }),
    ]);
  }

  async reject(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void> {
    await signAndSend(this.connection, wallet, [
      multisig.instructions.proposalReject({
        multisigPda: pk(t.multisigRef, "multisig"), transactionIndex: toTransactionIndex(p.chainRef), member: pk(wallet.address, "wallet"),
      }),
    ]);
  }

  async execute(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<{ signature: string }> {
    const { instruction, lookupTableAccounts } = await multisig.instructions.vaultTransactionExecute({
      connection: this.connection, multisigPda: pk(t.multisigRef, "multisig"),
      transactionIndex: toTransactionIndex(p.chainRef), member: pk(wallet.address, "wallet"),
    });
    if (lookupTableAccounts.length) throw new Error("Address lookup tables are not supported for payment proposals");
    const signature = await signAndSend(this.connection, wallet, [instruction]);
    return { signature };
  }
}

export { SQUADS_PROGRAM_ID };
