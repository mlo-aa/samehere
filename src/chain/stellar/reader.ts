import { Keypair, StrKey, hash, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import type {
  ChainReader, IncomingTransfer, TeamControl, TeamProposal, PaymentRequest, ProposalDetails, ProposalRef, ProposalState, ProposalStatus, TreasuryConfig, TreasuryRef, Units, VerifiedPayment,
} from "../port";
import {
  EXPLORER_BASE, TESTNET_PASSPHRASE, fromScVal, isContractId, isStellarAddress, sacAddress, scAddress, scU64, server, view, type StellarConfig,
} from "./common";

const LOOKBACK_LEDGERS = 17_280;
const WINDOW_LEDGERS = 4_000;
const STATUS: ProposalStatus[] = ["activa", "aprobada", "ejecutada", "rechazada"]; // contract: 0 active, 1 approved, 2 executed, 3 rejected
const hex = (b: unknown): string => Buffer.from(b as Uint8Array).toString("hex");
const amountOf = (v: unknown): bigint | null => {
  if (typeof v === "bigint") return v;
  // muxed transfers carry a map { amount, to_muxed_id }
  if (v && typeof v === "object" && "amount" in v) return amountOf((v as { amount: unknown }).amount);
  return null;
};

/** A raw contract v2 proposal as the chain returns it, to the app's shape. Payments (kind 0) are not team proposals: null. */
export function teamProposalOf(id: bigint | number | string, raw: { kind?: number; to: string; old?: string | null; memo: Uint8Array; approvals: string[]; rejections: string[]; status: number; epoch?: number }, currentEpoch: number): TeamProposal | null {
  const kind = Number(raw.kind ?? 0);
  if (kind !== 1 && kind !== 2) return null;
  return {
    id: String(id), kind: kind === 1 ? "replace" : "upgrade", status: STATUS[Number(raw.status)] ?? "fallida",
    approvals: raw.approvals.map(String), rejections: raw.rejections.map(String),
    ...(kind === 1 ? { old: raw.old ? String(raw.old) : undefined, to: String(raw.to) } : { wasmHash: hex(raw.memo) }),
    stale: Number(raw.epoch ?? 0) !== currentEpoch,
  };
}

/** A decoded contract event: topics and data as plain JS values. */
export interface DecodedEvent { contractId: string | null; topics: unknown[]; data: unknown }
export function decodeContractEvent(e: xdr.ContractEvent): DecodedEvent {
  const body = (e.body as unknown as { v0: { topics: xdr.ScVal[]; data: xdr.ScVal } }).v0;
  const id = e.contractId as unknown as { value: Uint8Array } | null;
  return { contractId: id ? StrKey.encodeContract(Buffer.from(id.value)) : null, topics: body.topics.map(fromScVal), data: fromScVal(body.data) };
}

/** SAC `transfer` events that moved `asset` from `from` to `to`. Pure: used by verifyPayment and the tests. */
export function transfersOf(events: DecodedEvent[], sac: string): { from: string; to: string; amount: bigint }[] {
  const out: { from: string; to: string; amount: bigint }[] = [];
  for (const e of events) {
    if (e.contractId !== sac || e.topics[0] !== "transfer" || e.topics.length < 3) continue;
    const amount = amountOf(e.data);
    if (amount === null) continue;
    out.push({ from: String(e.topics[1]), to: String(e.topics[2]), amount });
  }
  return out;
}

/** The treasury's own `executed` event: (id) -> (to, amount, memo). */
export function executedOf(events: DecodedEvent[], treasury: string): { id: bigint; to: string; amount: bigint; memo: string } | null {
  for (const e of events) {
    if (e.contractId !== treasury || e.topics[0] !== "executed" || !Array.isArray(e.data)) continue;
    const [to, amount, memo] = e.data as [unknown, unknown, unknown];
    const a = amountOf(amount);
    if (a === null) continue;
    return { id: BigInt(e.topics[1] as bigint | number), to: String(to), amount: a, memo: hex(memo) };
  }
  return null;
}

export class StellarReader implements ChainReader {
  readonly chain = "stellar" as const;
  private readonly srv: rpc.Server;
  constructor(cfg: StellarConfig) { this.srv = server(cfg); }

  validateAddress = isStellarAddress;
  explorerUrl(kind: "tx" | "address", value: string): string {
    if (kind === "tx") return `${EXPLORER_BASE}/tx/${value}`;
    return `${EXPLORER_BASE}/${isContractId(value) ? "contract" : "account"}/${value}`;
  }

  async getTreasuryConfig(multisigRef: string): Promise<TreasuryConfig> {
    if (!isContractId(multisigRef)) throw new Error("Not a Stellar contract address");
    const c = (await view(this.srv, multisigRef, "get_config")) as { admins: string[]; threshold: number };
    return { members: c.admins.map(String), threshold: Number(c.threshold), treasuryAddress: multisigRef };
  }

  /** The rotation and recovery state of a v2 treasury (`version` 1 = the first contract, which cannot rotate admins). Reads the newest proposals only. */
  async getTeamControl(multisigRef: string): Promise<TeamControl> {
    if (!isContractId(multisigRef)) throw new Error("Not a Stellar contract address");
    const cfg = (await view(this.srv, multisigRef, "get_config")) as { admins: string[]; threshold: number; owner?: string; epoch?: number };
    const members = cfg.admins.map(String), threshold = Number(cfg.threshold);
    let version = 1;
    try { version = Number(await view(this.srv, multisigRef, "version")); } catch { /* v1 has no version() */ }
    if (version < 2) return { version: 1, owner: null, epoch: 0, members, threshold, proposals: [], recovery: null };
    const epoch = Number(cfg.epoch ?? 0);
    const count = Number(await view(this.srv, multisigRef, "proposal_count"));
    const proposals: TeamProposal[] = [];
    for (let id = count; id >= 1 && id > count - 40; id--) {
      const raw = (await view(this.srv, multisigRef, "get_proposal", [scU64(BigInt(id))])) as Parameters<typeof teamProposalOf>[1];
      const tp = teamProposalOf(id, raw, epoch);
      if (tp) proposals.push(tp);
    }
    const rec = (await view(this.srv, multisigRef, "get_recovery")) as { admins: string[]; threshold: number; ready_at: bigint | number } | null | undefined;
    return {
      version, owner: cfg.owner ? String(cfg.owner) : null, epoch, members, threshold, proposals,
      recovery: rec ? { admins: rec.admins.map(String), threshold: Number(rec.threshold), readyAt: Number(rec.ready_at) } : null,
    };
  }

  /** Balance of the treasury contract in the asset's SAC (a contract account has no trustline: it lives in the SAC). */
  async getTreasuryBalance(t: TreasuryRef): Promise<Units> {
    const v = (await view(this.srv, sacAddress(t.asset.id), "balance", [scAddress(t.treasuryAddress)])) as bigint;
    return v.toString();
  }

  /** Newest first, from the SAC `transfer` events whose recipient is the treasury. Soroban RPC keeps about 7 days of events. */
  async listIncomingTransfers(t: TreasuryRef, opts: { untilSignature?: string; beforeSignature?: string; limit?: number } = {}): Promise<IncomingTransfer[]> {
    const latest = await this.srv.getLatestLedger();
    const health = await this.srv.getHealth();
    const sym = (n: string) => nativeToScVal(n, { type: "symbol" }).toXDR("base64");
    const to = scAddress(t.treasuryAddress).toXDR("base64");
    // A transfer from another holder is a `transfer` event; when the ISSUER sends it, the SAC emits `mint` instead (no `from`).
    const filters = [
      { type: "contract" as const, contractIds: [sacAddress(t.asset.id)], topics: [[sym("transfer"), "*", to, "*"]] },
      { type: "contract" as const, contractIds: [sacAddress(t.asset.id)], topics: [[sym("mint"), to, "*"]] },
    ];
    const all: IncomingTransfer[] = [];
    // Soroban RPC refuses requests that scan too many ledgers ("processing limit"), so the range is read in windows. The default
    // look-back is about one day of ledgers (17,280): deposits are picked up by the incremental sync long before that.
    const first = Math.max(health.oldestLedger, latest.sequence - LOOKBACK_LEDGERS);
    for (let from = first; from <= latest.sequence; from += WINDOW_LEDGERS) {
      let cursor: string | undefined;
      for (let page = 0; page < 20; page++) {
        const res: rpc.Api.GetEventsResponse = cursor
          ? await this.srv.getEvents({ filters, cursor, limit: 200 })
          : await this.srv.getEvents({ filters, startLedger: from, endLedger: Math.min(from + WINDOW_LEDGERS, latest.sequence + 1), limit: 200 });
        for (const ev of res.events) {
          const amount = amountOf(fromScVal(ev.value));
          if (amount === null) continue;
          all.push({ signature: ev.txHash, amountUnits: amount.toString(), fromAddress: fromScVal(ev.topic[0]) === "mint" ? null : String(fromScVal(ev.topic[1])), blockTime: Math.floor(new Date(ev.ledgerClosedAt).getTime() / 1000) });
        }
        if (res.events.length < 200 || !res.cursor) break;
        cursor = res.cursor;
      }
    }
    let list = all.reverse(); // newest first
    if (opts.beforeSignature) { const b = list.findIndex((x) => x.signature === opts.beforeSignature); if (b >= 0) list = list.slice(b + 1); }
    if (opts.untilSignature) { const i = list.findIndex((x) => x.signature === opts.untilSignature); if (i >= 0) list = list.slice(0, i); }
    return opts.limit !== undefined ? list.slice(0, opts.limit) : list;
  }

  private async proposal(t: TreasuryRef, p: ProposalRef) {
    if (!/^[0-9]+$/.test(p.chainRef)) throw new Error(`Invalid proposal reference "${p.chainRef}"`);
    const r = (await view(this.srv, t.treasuryAddress, "get_proposal", [scU64(p.chainRef)])) as {
      to: string; amount: bigint; memo: Uint8Array; approvals: string[]; rejections: string[]; status: number;
    };
    return r;
  }

  async getProposalState(t: TreasuryRef, p: ProposalRef): Promise<ProposalState> {
    const [r, cfg] = await Promise.all([this.proposal(t, p), this.getTreasuryConfig(t.treasuryAddress)]);
    const status = STATUS[Number(r.status)] ?? "fallida";
    let executeSignature: string | undefined;
    if (status === "ejecutada") executeSignature = await this.executeSignatureOf(t, p.chainRef);
    return { status, approvals: r.approvals.map(String), rejections: r.rejections.map(String), threshold: cfg.threshold, ...(executeSignature ? { executeSignature } : {}) };
  }

  private async executeSignatureOf(t: TreasuryRef, id: string): Promise<string | undefined> {
    const latest = await this.srv.getLatestLedger();
    const health = await this.srv.getHealth();
    const res = await this.srv.getEvents({
      filters: [{ type: "contract", contractIds: [t.treasuryAddress], topics: [[nativeToScVal("executed", { type: "symbol" }).toXDR("base64"), scU64(id).toXDR("base64")]] }],
      startLedger: Math.max(health.oldestLedger, latest.sequence - 4_000), endLedger: latest.sequence + 1, limit: 5,
    });
    return res.events.at(-1)?.txHash;
  }

  async getProposalDetails(t: TreasuryRef, p: ProposalRef): Promise<ProposalDetails> {
    const r = await this.proposal(t, p);
    return { to: String(r.to), amountUnits: r.amount.toString(), assetId: t.asset.id, memo: hex(r.memo) };
  }

  /**
   * The payment is proven by the transaction itself: it must have succeeded, the treasury must have emitted `executed` with the
   * requested recipient, amount and memo, and the asset's SAC must show a transfer treasury -> recipient of exactly that amount.
   * Never throws for a bad payment: it returns ok:false with a reason.
   */
  async verifyPayment(t: TreasuryRef, req: PaymentRequest, signature: string): Promise<VerifiedPayment> {
    const bad = (reason: string): VerifiedPayment => ({ ok: false, reason, signature });
    let tx: rpc.Api.GetTransactionResponse;
    try { tx = await this.srv.getTransaction(signature); } catch { return bad("transaction could not be read"); }
    if (tx.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return bad("transaction not found");
    if (tx.status !== rpc.Api.GetTransactionStatus.SUCCESS) return bad("transaction failed");
    const events = (tx.events?.contractEventsXdr ?? []).flat().map(decodeContractEvent);
    const executed = executedOf(events, t.treasuryAddress);
    if (!executed) return bad("the treasury did not execute a payment in this transaction");
    if (executed.to !== req.to) return bad("recipient mismatch");
    if (executed.amount.toString() !== req.amountUnits) return bad("amount mismatch");
    if (req.memo !== undefined && executed.memo !== req.memo) return bad("memo mismatch");
    const moved = transfersOf(events, sacAddress(t.asset.id)).find((x) => x.from === t.treasuryAddress && x.to === req.to && x.amount.toString() === req.amountUnits);
    if (!moved) return bad("the asset did not move from the treasury to the recipient");
    return { ok: true, signature, paidUnits: moved.amount.toString(), to: req.to, blockTime: tx.createdAt };
  }

  /** SEP-53: sign/verify `sha256("Stellar Signed Message:\n" + message)`. Only G accounts hold ed25519 keys. */
  async verifyMessageSignature(address: string, message: Uint8Array, signature: Uint8Array): Promise<boolean> {
    try {
      if (!StrKey.isValidEd25519PublicKey(address)) return false;
      const payload = hash(Buffer.concat([Buffer.from("Stellar Signed Message:\n"), Buffer.from(message)]));
      return Keypair.fromPublicKey(address).verify(payload, Buffer.from(signature));
    } catch { return false; }
  }
}

export { TESTNET_PASSPHRASE };
