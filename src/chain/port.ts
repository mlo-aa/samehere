// Chain port: the only contract the rest of the app knows about. See CLAUDE.md section 5.
// Changes from the original CLAUDE.md draft are documented in docs/progress.md (C1).

export type Units = string; // decimal integer as text, minimum units ("1000000000" = 1000 with 6 decimals)
export interface AssetRef { code: string; id: string; decimals: number }
export type ChainName = "solana" | "stellar";
export interface TreasuryRef {
  chain: ChainName;
  multisigRef: string;        // Solana: multisig address
  treasuryAddress: string;    // Solana: vault (vault index 0)
  asset: AssetRef;
  threshold: number;
  members: string[];
}
export interface IncomingTransfer { signature: string; amountUnits: Units; fromAddress: string | null; blockTime: number | null }
export interface PaymentRequest {
  to: string;                 // recipient wallet address (Solana: owner wallet, the adapter derives its token account)
  amountUnits: Units;
  memo?: string;              // SHA-256 hex of the receipt; sent in the vault transaction and checked by verifyPayment
}
export interface ProposalRef { chainRef: string; payload?: unknown } // Solana: transaction index
export type ProposalStatus = "activa" | "aprobada" | "ejecutada" | "rechazada" | "fallida";
/** `approvals`/`rejections` are sets of member addresses: their order is NOT the vote order. */
export interface ProposalState { status: ProposalStatus; approvals: string[]; rejections: string[]; threshold: number; executeSignature?: string }
/** What a proposal would actually pay, read from the chain (not from what anyone claims). */
export interface ProposalDetails { to: string; amountUnits: Units; assetId: string; memo?: string }
export interface VerifiedPayment { ok: boolean; reason?: string; signature: string; paidUnits?: Units; to?: string; blockTime?: number }

/** What the chain itself says about a treasury (source of truth for admin checks). Members are a set. */
export interface TreasuryConfig { members: string[]; threshold: number; treasuryAddress: string }

/** A proposal that is not a payment (Stellar contract v2): swap one admin for another, or run other contract code. */
export interface TeamProposal {
  id: string; kind: "replace" | "upgrade"; status: ProposalStatus; approvals: string[]; rejections: string[];
  /** replace: the admin leaving (`old`) and the one arriving (`to`). upgrade: `wasmHash`. */
  old?: string; to?: string; wasmHash?: string;
  /** Opened before an emergency recovery replaced the team: it can no longer be voted or executed. */
  stale: boolean;
}
/** What a v2 treasury says about changing its own team. `version` is 1 for the first contract, which cannot rotate admins. */
export interface TeamControl {
  version: number; owner: string | null; epoch: number; members: string[]; threshold: number;
  proposals: TeamProposal[];
  /** A pending emergency recovery: the team that takes over at `readyAt` (unix seconds) unless an admin cancels it. */
  recovery: { admins: string[]; threshold: number; readyAt: number } | null;
}

// Used on the SERVER (no wallet needed)
export interface ChainReader {
  readonly chain: ChainName;
  /** Reads membership, threshold and the deposit address from the chain. Throws if the treasury does not exist. */
  getTreasuryConfig(multisigRef: string): Promise<TreasuryConfig>;
  /** Optional (Stellar contract v2): the rotation and recovery state. Absent on chains that cannot do it. */
  getTeamControl?(multisigRef: string): Promise<TeamControl>;
  getTreasuryBalance(t: TreasuryRef): Promise<Units>;
  /**
   * Newest first. `untilSignature` is exclusive: stops at (and excludes) that signature.
   * `beforeSignature` is exclusive too: starts right after (older than) that signature, to page backwards.
   */
  listIncomingTransfers(t: TreasuryRef, opts?: { untilSignature?: string; beforeSignature?: string; limit?: number }): Promise<IncomingTransfer[]>;
  /** True only if `signature` is a valid signature of `message` by the key behind `address`. Never throws. */
  verifyMessageSignature(address: string, message: Uint8Array, signature: Uint8Array): Promise<boolean>;
  getProposalState(t: TreasuryRef, p: ProposalRef): Promise<ProposalState>;
  /**
   * The payment a proposal contains, decoded from the chain. Throws if the proposal does anything else than ONE plain
   * payment of the treasury asset (extra instructions, other programs, several transfers): it must never look harmless.
   */
  getProposalDetails(t: TreasuryRef, p: ProposalRef): Promise<ProposalDetails>;
  /** Never throws for a bad payment: returns ok:false with a reason. */
  verifyPayment(t: TreasuryRef, req: PaymentRequest, signature: string): Promise<VerifiedPayment>;
  validateAddress(address: string): boolean;
  explorerUrl(kind: "tx" | "address", value: string): string;
}

// Used in the BROWSER (signs with the user's wallet)
export interface WalletPort {
  address: string;
  signTransaction(tx: unknown): Promise<unknown>;
  /** Signs arbitrary bytes (used to prove control of the wallet). Throws if the wallet cannot sign messages. */
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  /**
   * Optional. A wallet that never hands out a raw signature but sends a program call through its own service. When present, the Solana
   * adapter uses it instead of signTransaction and gets the transaction signature back once submitted. `instructions` are web3.js
   * TransactionInstruction objects. The Stellar wallet does not use it.
   */
  sendInstructions?(instructions: unknown[]): Promise<string>;
  /**
   * Optional. A smart wallet (a Stellar C… address, with a passkey) cannot be the source of a transaction: it receives ONE contract call as base64 XDR
   * (an invokeHostFunction operation), signs its own authorization with the passkey and has samehere's sponsor send it and pay the fee.
   * When present, the Stellar adapter uses it instead of signTransaction.
   */
  invokeOperation?(operationXdr: string): Promise<{ hash: string; returnValue: string | null }>;
  /** Optional. A smart wallet cannot deploy contracts: samehere's sponsor deploys an EMPTY treasury and returns its address; the wallet then initializes it. */
  deployTreasury?(): Promise<string>;
}
export interface ChainSigner {
  readonly chain: ChainName;
  /**
   * `declared` is the team the organization promises (default 2 of 3). Solana ignores it (the app enforces readiness itself); the
   * Stellar contract stores it and refuses payments until the chain matches it.
   */
  createTreasury(input: { members: string[]; threshold: number; asset: AssetRef; declared?: { threshold: number; members: number } }, wallet: WalletPort): Promise<TreasuryRef>;
  createPaymentProposal(t: TreasuryRef, req: PaymentRequest, wallet: WalletPort): Promise<ProposalRef>;
  approve(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void>;
  reject(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<void>;
  execute(t: TreasuryRef, p: ProposalRef, wallet: WalletPort): Promise<{ signature: string }>;
  /**
   * Team bootstrap: adds ONE member and, optionally, sets a new threshold, as one atomic change signed by `wallet`.
   * Only allowed while the chain threshold is 1 (a lone member can decide alone); once the account asks for more approvals,
   * changing the team needs those approvals and this method refuses. The signer must be a current member.
   * `declared` is the team the organization promises: the adapter refuses a change that would add a seat beyond it, or that would fill
   * the last seat without the declared threshold. `member` absent = only change the threshold (finish a stuck setup).
   * Returns what the chain says afterwards.
   */
  /** Optional (Stellar contract v2). Any admin opens a proposal to replace admin `old` by `next`; it needs the threshold's approvals, then `execute`. */
  proposeReplace?(t: TreasuryRef, input: { old: string; next: string }, wallet: WalletPort): Promise<ProposalRef>;
  /** Optional (Stellar contract v2). Opens a proposal to run other contract code (`wasmHash`, an uploaded WASM). */
  proposeUpgrade?(t: TreasuryRef, wasmHash: string, wallet: WalletPort): Promise<ProposalRef>;
  /** Optional (Stellar contract v2), EMERGENCY: the owner names the declared team that takes over after 7 days unless an admin cancels. */
  startRecovery?(t: TreasuryRef, input: { admins: string[]; threshold: number }, wallet: WalletPort): Promise<void>;
  cancelRecovery?(t: TreasuryRef, wallet: WalletPort): Promise<void>;
  finishRecovery?(t: TreasuryRef, wallet: WalletPort): Promise<void>;
  addMember(t: TreasuryRef, input: { member?: string; newThreshold?: number; declared: { threshold: number; members: number } }, wallet: WalletPort): Promise<{ members: string[]; threshold: number }>;
}
