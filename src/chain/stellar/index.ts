// Skeleton only: every method throws. A real Stellar adapter is out of scope for the MVP (CLAUDE.md section 11).
import type { ChainReader, ChainSigner, IncomingTransfer, ProposalDetails, ProposalRef, ProposalState, TreasuryConfig, TreasuryRef, Units, VerifiedPayment } from "../port";

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`NotImplemented: stellar.${what}`);
    this.name = "NotImplementedError";
  }
}
const ni = (what: string): never => { throw new NotImplementedError(what); };

// Methods omit their parameters on purpose: a method with fewer parameters still satisfies the port.
export class StellarReader implements ChainReader {
  readonly chain = "stellar" as const;
  getTreasuryConfig(): Promise<TreasuryConfig> { return ni("getTreasuryConfig"); }
  getTreasuryBalance(): Promise<Units> { return ni("getTreasuryBalance"); }
  listIncomingTransfers(): Promise<IncomingTransfer[]> { return ni("listIncomingTransfers"); }
  getProposalState(): Promise<ProposalState> { return ni("getProposalState"); }
  getProposalDetails(): Promise<ProposalDetails> { return ni("getProposalDetails"); }
  verifyPayment(): Promise<VerifiedPayment> { return ni("verifyPayment"); }
  validateAddress(): boolean { return ni("validateAddress"); }
  verifyMessageSignature(): Promise<boolean> { return ni("verifyMessageSignature"); }
  explorerUrl(): string { return ni("explorerUrl"); }
}

export class StellarSigner implements ChainSigner {
  readonly chain = "stellar" as const;
  createTreasury(): Promise<TreasuryRef> { return ni("createTreasury"); }
  createPaymentProposal(): Promise<ProposalRef> { return ni("createPaymentProposal"); }
  approve(): Promise<void> { return ni("approve"); }
  reject(): Promise<void> { return ni("reject"); }
  execute(): Promise<{ signature: string }> { return ni("execute"); }
  addMember(): Promise<{ members: string[]; threshold: number }> { return ni("addMember"); }
}
