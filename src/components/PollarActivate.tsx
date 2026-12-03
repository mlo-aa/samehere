"use client";

// One place for "get your Stellar account going" so every screen says the same thing in the same state: a button that is disabled while
// Pollar loads, "Creating your account…" with Pollar's own reason, a timeout with a retry, a config error with a retry, and short errors.
import type { ReactNode } from "react";
import { useT } from "@/i18n/client";
import type { Activation } from "@/app/orgs/new/createOrgFlow";

export const Spinner = () => <span aria-hidden="true" className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />;

export interface PollarActivateProps {
  activation: Activation;
  /** Pollar's `walletNotReadyReason`, when it has one. */
  reason?: string | null;
  onActivate: () => void;
  onRetryConfig?: () => void;
  /** The button when nothing is wrong yet (it signs in, or creates the missing Stellar wallet). */
  idleLabel: ReactNode;
  /** Only the create-community screen has an "Advanced options" with Solana to point to. */
  pointToSolana?: boolean;
}

export default function PollarActivate({ activation, reason, onActivate, onRetryConfig, idleLabel, pointToSolana = false }: PollarActivateProps) {
  const t = useT();
  const why = reason ? <span className="block text-sm opacity-80">{reason}</span> : null;
  if (activation === "creating") return <p className="notice flex flex-col gap-1" role="status"><span className="flex items-center gap-2"><Spinner />{t("Creating your account…")}</span>{why}</p>;
  if (activation === "unavailable") {
    return <p className="notice notice-warn" role="alert">{pointToSolana ? t("Stellar accounts are not available in this app yet. Choose Solana in Advanced options.") : t("Stellar accounts are not available in this app yet.")}</p>;
  }
  if (activation === "config_error") {
    return (
      <div className="flex flex-col gap-2">
        <p className="notice notice-danger" role="alert">{t("We could not load the sign-in service. Try again.")}</p>
        <button type="button" onClick={onRetryConfig} className="btn btn-outline btn-sm self-start">{t("Try again")}</button>
      </div>
    );
  }
  const loading = activation === "loading";
  const problem = activation === "failed" || activation === "timeout";
  return (
    <div className="flex flex-col gap-2">
      {activation === "failed" && <p className="notice notice-danger" role="alert">{t("We could not set up your Stellar account. Try again.")}{why}</p>}
      {activation === "timeout" && <p className="notice notice-warn" role="alert">{t("Your account is taking longer than expected. Try again.")}{why}</p>}
      <button type="button" onClick={onActivate} disabled={loading} aria-busy={loading} className="btn btn-outline inline-flex items-center gap-2 self-start">
        {loading && <Spinner />}{problem ? t("Try again") : idleLabel}
      </button>
    </div>
  );
}
