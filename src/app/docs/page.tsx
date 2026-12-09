import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import LangToggle from "@/components/LangToggle";
import Logo from "@/components/Logo";
import { PageSkeleton } from "@/components/ui/Skeleton";
import { BRAND } from "@/config/brand";
import { I18nProvider } from "@/i18n/client";
import { getLocale, getT } from "@/i18n/server";

export const metadata: Metadata = { title: "Docs", description: "How samehere works: shared treasury, receipts, on-chain approvals, and wallets with Pollar." };

// Public on purpose: /docs is not under /app or /orgs, so the proxy never asks for a session. The language comes from the cookie.
export default function DocsPage() {
  return <Suspense fallback={<PageSkeleton narrow />}><Content /></Suspense>;
}

async function Content() {
  const t = await getT();
  const locale = await getLocale();
  const steps = [
    t("Someone files a request and attaches the receipt. The server fingerprints the file (SHA-256)."),
    t("An AI model suggests the provider, amount, date and category. A person confirms or corrects every field."),
    t("An admin proposes the payment on-chain. The request can't spend more than its fund has free."),
    t("Admins approve with their wallets until the declared threshold (2 of 3) is reached. The admin who proposes counts as the first approval."),
    t("The last approval also executes the payment from the shared account, in the same action."),
    t("The server checks the transaction on the blockchain (token, amount, recipient, memo). Only then does the request show Paid · verified on-chain."),
  ];
  const walletSteps = [
    t("An admin invites the email of admin 2 (and later admin 3)."),
    t("The invitee signs in to samehere with that same email. They open their Pollar wallet with an email code: no extension, no seed phrase."),
    t("An existing admin adds that wallet to the shared account on-chain. The invitee becomes an admin only when the chain lists the wallet."),
    t("Payments stay off until the declared 2-of-3 team is complete. Then the threshold is 2 and payments turn on."),
  ];
  return (
    <div lang={locale} className="mx-auto flex w-full max-w-5xl flex-col gap-14 px-6 pb-16 pt-10 sm:pt-16">
      <header className="flex flex-col gap-4">
        <p className="label">{t("Docs")}</p>
        <h1 style={{ fontSize: "clamp(2.2rem, 6vw, 3.6rem)", lineHeight: 1.05 }}>{t("How samehere works")}</h1>
        <p className="max-w-2xl text-lg text-ink-500">{t("A short guide for communities and for people reviewing the project.")}</p>
      </header>

      <section aria-labelledby="what" className="flex flex-col gap-4">
        <h2 id="what" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("What samehere is")}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="card card-pad"><h3 className="text-xl">{t("A shared 2-of-3 account")}</h3><p className="mt-2 text-ink-500">{t("The money lives in a shared multisig account. No single person can move it alone.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("Receipts, with AI only suggesting")}</h3><p className="mt-2 text-ink-500">{t("Every request carries a receipt. The AI pre-fills the fields; a person decides. The AI never approves, signs or moves money.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("Approvals on the blockchain")}</h3><p className="mt-2 text-ink-500">{t("Admins approve with their wallets, and the votes are read from the chain, not from a database flag.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("Paid only after verification")}</h3><p className="mt-2 text-ink-500">{t("Only the server marks a request Paid, after it verifies the transaction on the blockchain.")}</p></div>
        </div>
      </section>

      <section aria-labelledby="payment" className="flex flex-col gap-4">
        <h2 id="payment" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("How a payment works")}</h2>
        <ol className="card card-pad flex flex-col gap-3">
          {steps.map((s, i) => (
            <li key={s} className="flex gap-3"><span aria-hidden="true" className="tabular grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink text-xs text-white">{i + 1}</span><span>{s}</span></li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="wallets" className="card card-hero tex relative overflow-hidden p-6 sm:p-10">
        <div className="relative flex flex-col gap-6">
          <div>
            <p className="label">{t("Everyone")}</p>
            <h2 id="wallets" className="mt-2" style={{ fontSize: "clamp(1.9rem, 5vw, 3rem)", lineHeight: 1.05 }}>{t("Wallets with Pollar")}</h2>
            <p className="mt-3 max-w-3xl text-lg text-ink">{t("You sign in to samehere with a passkey, or with email and password. Your wallet opens with an email code sent to that same email: it is a Stellar wallet made by Pollar, with no extension and no seed phrase.")}</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-3xl bg-off p-5 text-ink">
              <h3 className="text-xl">{t("How they join")}</h3>
              <ol className="mt-3 flex flex-col gap-3 text-sm">
                {walletSteps.map((s, i) => <li key={s} className="flex gap-3"><span aria-hidden="true" className="tabular grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-xs text-white">{i + 1}</span><span>{s}</span></li>)}
              </ol>
            </div>
            <div className="rounded-3xl bg-off p-5 text-ink">
              <h3 className="text-xl">{t("Test mode and who holds the keys")}</h3>
              <ul className="mt-3 flex list-disc flex-col gap-3 pl-5 text-sm">
                <li>{t("samehere runs in test mode only. The coins are worthless test coins.")}</li>
                <li>{t("Pollar holds your wallet and signs for you when you approve an action, so you can open the same wallet from any device. samehere never sees its key.")}</li>
                <li>{t("The passkey you create in samehere only signs you in to samehere. Your wallet has its own email-code sign-in; the two are separate.")}</li>
              </ul>
              <p className="mt-4 text-sm">
                <a className="underline underline-offset-4" href="https://docs.pollar.xyz" target="_blank" rel="noreferrer">{t("Read the Pollar docs")}</a>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="stellar" className="flex flex-col gap-4">
        <h2 id="stellar" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("Stellar")}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="card card-pad">
            <h3 className="text-xl">{t("A treasury contract of our own")}</h3>
            <p className="mt-2 text-ink-500">{t("On Stellar, the shared account is a Soroban contract written for samehere. Admins propose, approve and reject; the contract itself refuses to pay until the declared 2-of-3 team is in place.")}</p>
          </div>
          <div className="card card-pad">
            <h3 className="text-xl">{t("Circle's test USDC")}</h3>
            <p className="mt-2 text-ink-500">{t("The asset is Circle's test USDC on Stellar (issuer GBBD47IF…LFLA5, 7 decimals). The recipient needs a trustline. Test USDC comes from the Circle faucet.")}</p>
            <p className="mt-2 text-sm"><a className="underline underline-offset-4" href="https://faucet.circle.com/" target="_blank" rel="noreferrer">{t("Circle faucet")}</a></p>
          </div>
          <div className="card card-pad md:col-span-2">
            <h3 className="text-xl">{t("Replacing an admin")}</h3>
            <p className="mt-2 text-ink-500">{t("If an admin loses access to their wallet, the team replaces them on-chain: an admin proposes the swap, the others approve until the threshold is reached, and the new admin takes the seat. The owner also has an emergency recovery that waits 7 days and that any admin can cancel.")}</p>
          </div>
          <div className="card card-pad md:col-span-2">
            <h3 className="text-xl">{t("Deposits go through the asset contract")}</h3>
            <p className="mt-2 text-ink-500">{t("The treasury is a contract address (C…), not a classic account. Deposits to it are transfers of the asset's Stellar Asset Contract, not a classic Payment, and samehere finds them by reading those events. Wallets are Pollar wallets on Stellar, and the other admins join by email.")}</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="passkeys" className="flex flex-col gap-4">
        <h2 id="passkeys" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("Signing in with a passkey")}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="card card-pad"><h3 className="text-xl">{t("Optional, and nothing else changes")}</h3><p className="mt-2 text-ink-500">{t("Add a passkey in Account settings and sign in with your fingerprint, face or device PIN, without typing an email. Your password and email links keep working exactly as before.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("How it is checked")}</h3><p className="mt-2 text-ink-500">{t("The server issues a one-time challenge, verifies the signature of your device against the public key it stored, and only then opens your session. A passkey session cannot accept email invitations: that still needs a real email link.")}</p></div>
        </div>
      </section>

      <section aria-labelledby="finance" className="flex flex-col gap-4">
        <h2 id="finance" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("Finance dashboard")}</h2>
        <div className="grid gap-3 md:grid-cols-3">
          <div className="card card-pad"><h3 className="text-xl">{t("Where the money is")}</h3><p className="mt-2 text-ink-500">{t("Administrators see the balance read from the chain, what came in and went out this month and last month, the average monthly spend, and how many months the balance lasts at that pace.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("What waits for a signature")}</h3><p className="mt-2 text-ink-500">{t("The approval queue lists pending requests oldest first, marks the ones waiting more than 3 days, and shows which admins still have to sign.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("Reports you can download")}</h3><p className="mt-2 text-ink-500">{t("Choose a date range and download a CSV or a PDF with every request, its status, a link to the receipt and a link to the transaction on the explorer. Only administrators can export.")}</p></div>
        </div>
      </section>

      <section aria-labelledby="profile" className="flex flex-col gap-4">
        <h2 id="profile" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("Your community's profile")}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="card card-pad"><h3 className="text-xl">{t("Optional, and only for admins")}</h3><p className="mt-2 text-ink-500">{t("After creating your community, add a short description and a logo in Community settings. Nobody has to: without a logo we show your initials.")}</p></div>
          <div className="card card-pad"><h3 className="text-xl">{t("Where it appears")}</h3><p className="mt-2 text-ink-500">{t("On the overview, the sidebar, the finance dashboard and the header of the CSV and PDF reports. Images up to 1 MB; we crop them to a square.")}</p></div>
        </div>
      </section>

      <section aria-labelledby="try" className="flex flex-col items-start gap-4">
        <h2 id="try" style={{ fontSize: "clamp(1.6rem, 4vw, 2.2rem)" }}>{t("Try it")}</h2>
        <p className="max-w-2xl text-ink-500">{t("Create an account, open the dashboard and start an organization. Everything runs in test mode with test tokens.")}</p>
        <Link href="/login" className="btn btn-primary">{t("Create an account")}</Link>
      </section>

      <footer className="flex flex-col gap-4 border-t border-stone pt-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Logo size={22} />
          <nav aria-label={t("Footer")} className="flex flex-wrap items-center gap-5 text-sm">
            <Link href="/" className="underline-offset-4 hover:underline">{t("Back to the landing")}</Link>
            <a href="https://x.com/trysamehere" target="_blank" rel="noreferrer noopener" className="underline-offset-4 hover:underline">X</a>
            <Link href="/login" className="underline-offset-4 hover:underline">{t("Sign in")}</Link>
            <I18nProvider locale={locale}><LangToggle /></I18nProvider>
          </nav>
        </div>
        <p className="max-w-2xl text-sm text-ink-500">{t(BRAND.tagline)} {t("Not custody, not tax or accounting advice.")}</p>
      </footer>
    </div>
  );
}
