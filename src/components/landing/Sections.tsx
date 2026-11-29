// Landing sections that need no client code. Photos are decorative backgrounds (alt=""), always under an overlay so text stays readable.
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { FaintShape, Shape, StatusChip } from "@/components/BrandShapes";
import Logo from "@/components/Logo";
import { BRAND } from "@/config/brand";
import Reveal from "./Reveal";

export function Hero({ actions }: { actions: ReactNode }) {
  return (
    <section className="relative isolate mx-3 mt-1 overflow-hidden rounded-[2rem] text-white sm:mx-6">
      <div className="absolute inset-0 -z-20 overflow-hidden">
        <Image src="/images/sky-hero.jpg" alt="" fill priority sizes="100vw" quality={70} className="drift object-cover object-right" />
      </div>
      {/* Legibility: a dark ocean veil that is strongest where the text sits (left / top on phones). */}
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-ocean-900/85 via-ocean-900/70 to-ocean-900/40 lg:bg-gradient-to-r lg:from-ocean-900/85 lg:via-ocean-900/55 lg:to-transparent" />
      <div aria-hidden="true" className="absolute -left-20 top-10 -z-10 h-80 w-80 rounded-full bg-lime/20 blur-3xl" />
      <div className="mx-auto grid w-full max-w-5xl items-center gap-14 px-6 pb-20 pt-16 sm:pt-24 lg:grid-cols-[1.1fr_0.9fr] lg:pb-28">
        <div className="flex flex-col gap-6">
          <div className="rise"><p className="glass inline-flex w-fit items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium"><Shape width={16} />Solana devnet · USDC · 2-of-3 approvals</p></div>
          <div className="rise" style={{ "--d": "80ms" } as React.CSSProperties}><h1 className="text-5xl sm:text-6xl lg:text-7xl" style={{ fontSize: "clamp(2.6rem, 8vw, 4.75rem)" }}>Shared money.<br /><span className="text-lime [text-shadow:0_0_40px_rgb(203_234_78/0.45)]">Shared decisions.</span></h1></div>
          <div className="rise" style={{ "--d": "160ms" } as React.CSSProperties}><p className="max-w-lg text-lg text-white/90 sm:text-xl">A shared account for your community. Upload the receipt, your team approves, and we check the payment on-chain.</p></div>
          <div className="rise" style={{ "--d": "240ms" } as React.CSSProperties}>{actions}</div>
        </div>
        <div className="relative hidden lg:block" aria-hidden="true">
          <div className="floaty glass rounded-3xl p-5 shadow-2xl">
            <div className="label !text-white/70">Receipt</div>
            <div className="mt-1 text-lg font-semibold tracking-tight">Venue for the community event</div>
            <div className="tabular text-3xl font-semibold tracking-tight">1,000 USDC</div>
            <div className="mt-2 break-all font-mono text-xs text-white/70">SHA-256 a4f1…9c2e</div>
          </div>
          <div className="glass ml-10 mt-4 rounded-3xl p-5 shadow-2xl">
            <div className="label !text-white/70">Proposal · 2 of 3</div>
            <div className="my-3 flex gap-2"><Shape width={40} /><Shape width={40} /><Shape width={40} stroke="#fff" /></div>
          </div>
          <div className="glass ml-4 mt-4 flex items-center justify-between gap-3 rounded-3xl p-5 shadow-2xl">
            <StatusChip status="pagado" />
            <span className="font-mono text-xs text-white/70">Tx 5Ax1…7xsz</span>
          </div>
        </div>
      </div>
    </section>
  );
}

const VALUE = [
  { t: "No one holds the money alone", d: "Funds live in a multisig. Every payment needs the approvals your group agreed on." },
  { t: "Every expense has a receipt", d: "The file is hashed with SHA-256 and kept private. What was approved is what gets paid." },
  { t: "Paid means proven", d: "A request only turns Paid after the server verifies the transfer on the blockchain." },
] as const;

export function ValueProps() {
  return (
    <section aria-labelledby="value-title" className="mx-auto w-full max-w-5xl px-6 py-20 sm:py-28">
      <Reveal><p className="label">Why SameHere</p></Reveal>
      <Reveal delay={80}><h2 id="value-title" className="mt-3 max-w-2xl text-4xl sm:text-5xl" style={{ fontSize: "clamp(2rem, 5vw, 3rem)" }}>Run shared funds the way a good treasurer would, without the spreadsheet.</h2></Reveal>
      <ul className="mt-12 grid gap-4 md:grid-cols-3">
        {VALUE.map((v, i) => (
          <li key={v.t}><Reveal delay={i * 100} className="h-full">
            <div className="card-lift group relative h-full overflow-hidden rounded-3xl border border-stone bg-white p-6">
              <div aria-hidden="true" className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-lime/30 blur-2xl transition-opacity duration-500 group-hover:opacity-100 md:opacity-60" />
              <Shape width={36} className="relative" />
              <h3 className="relative mt-5 text-xl">{v.t}</h3>
              <p className="relative mt-2 text-ink-500">{v.d}</p>
            </div>
          </Reveal></li>
        ))}
      </ul>
    </section>
  );
}

const FEATURES = [
  { t: "Funds with rules", d: "Split incoming money into funds. A request cannot spend more than the fund has free." },
  { t: "AI that only suggests", d: "Receipt reading pre-fills the form. It cannot approve, sign or move money." },
  { t: "On-chain verification", d: "Payments are checked against the transaction itself: destination, amount and token." },
  { t: "Roles for everyone", d: "Admins decide, requesters ask, readers follow along. Admins are proven with a wallet signature." },
  { t: "Public report", d: "Share a read-only page with totals, categories, transaction links and receipt hashes. No names." },
  { t: "Built on Squads", d: "Treasury and approvals use the Squads v4 multisig on Solana, with USDC." },
] as const;

export function Features() {
  return (
    <section aria-labelledby="features-title" className="mx-auto w-full max-w-5xl px-6 pb-20 sm:pb-28">
      <Reveal><p className="label">Features</p></Reveal>
      <Reveal delay={80}><h2 id="features-title" className="mt-3 max-w-2xl" style={{ fontSize: "clamp(2rem, 5vw, 3rem)" }}>Everything a small group needs, nothing it doesn&apos;t.</h2></Reveal>
      <ul className="mt-12 grid gap-px overflow-hidden rounded-3xl border border-stone bg-stone sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((f, i) => (
          <li key={f.t} className="bg-off">
            <Reveal delay={(i % 3) * 80} className="h-full">
              <div className="group h-full p-6 transition-colors duration-300 hover:bg-white">
                <div aria-hidden="true" className="h-1 w-8 rounded-full bg-lime transition-all duration-300 group-hover:w-16" />
                <h3 className="mt-4 text-xl">{f.t}</h3>
                <p className="mt-2 text-ink-500">{f.d}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SAFE = [
  { t: "Not custody", d: "SameHere never holds your funds. They sit in your own multisig on Solana." },
  { t: "AI cannot act", d: "The model has no tools. Its output is validated and only ever fills a form for a person to confirm." },
  { t: "Receipts are tamper-evident", d: "Files are private and hashed. Change a byte and the hash no longer matches." },
  { t: "Public by choice", d: "Reports are private until an admin turns them on, and they never show receipt files or people." },
] as const;

export function Security() {
  return (
    <section id="security" aria-labelledby="security-title" className="relative isolate mx-3 overflow-hidden rounded-[2rem] sm:mx-6">
      <Image src="/images/sky-calm.jpg" alt="" fill sizes="100vw" quality={60} className="-z-20 object-cover" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-white/10 to-off/60" />
      <div className="mx-auto grid w-full max-w-5xl gap-10 px-6 py-20 sm:py-28 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="flex flex-col gap-4">
          <Reveal><p className="label !text-ink">Security and transparency</p></Reveal>
          <Reveal delay={80}><h2 id="security-title" style={{ fontSize: "clamp(2rem, 5vw, 3rem)" }}>Trust that you can check.</h2></Reveal>
          <Reveal delay={160}><p className="max-w-md text-lg text-ink">Everything important is verifiable: approvals and payments live on the blockchain, and receipts carry a fingerprint.</p></Reveal>
          <Reveal delay={240}><p className="w-fit rounded-2xl bg-white/80 px-4 py-3 text-sm text-ink backdrop-blur"><b>Heads up:</b> this is a Solana devnet demo. No real money moves, and it is not tax or accounting advice.</p></Reveal>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {SAFE.map((s, i) => (
            <li key={s.t}><Reveal delay={i * 90} className="h-full">
              <div className="h-full rounded-3xl border border-white/70 bg-white/85 p-5 shadow-xl backdrop-blur-md">
                <h3 className="text-lg">{s.t}</h3>
                <p className="mt-2 text-sm text-ink-500">{s.d}</p>
              </div>
            </Reveal></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function FinalCta({ actions }: { actions: ReactNode }) {
  return (
    <section aria-labelledby="cta-title" className="relative isolate mx-3 mt-6 overflow-hidden rounded-[2rem] bg-ocean-900 text-white sm:mx-6">
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_50%_0%,rgb(74_138_200/0.55),transparent_70%)]" />
      <div aria-hidden="true" className="absolute left-1/2 top-0 -z-10 h-64 w-64 -translate-x-1/2 rounded-full bg-lime/25 blur-3xl" />
      <FaintShape className="-left-24 top-4 !opacity-[0.1]" />
      <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-6 py-20 text-center sm:py-28">
        <Reveal><h2 id="cta-title" style={{ fontSize: "clamp(2.2rem, 6vw, 3.5rem)" }}>Start your shared account.</h2></Reveal>
        <Reveal delay={80}><p className="max-w-md text-lg text-white/85">Create an account, set up your organization and make your first request in minutes.</p></Reveal>
        <Reveal delay={160}>{actions}</Reveal>
      </div>
    </section>
  );
}

export function SiteFooter() {
  return (
    <footer className="relative mt-16 overflow-hidden">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Logo size={22} />
          <nav aria-label="Footer" className="flex flex-wrap gap-5 text-sm">
            <Link href="#how" className="underline-offset-4 hover:underline">How it works</Link>
            <Link href="#security" className="underline-offset-4 hover:underline">Security</Link>
            <Link href="/login" className="underline-offset-4 hover:underline">Sign in</Link>
          </nav>
        </div>
        <p className="max-w-2xl text-sm text-ink-500">{BRAND.tagline} Built for the dev3pack hackathon on Solana devnet. Not custody, not tax or accounting advice.</p>
        <p className="max-w-3xl text-xs text-ink-500">
          Sky photos: <a className="underline" href="https://www.pexels.com/photo/serene-blue-sky-with-soft-white-clouds-39037835/" target="_blank" rel="noreferrer">Kaiya Inouye</a> (Pexels License),{" "}
          <a className="underline" href="https://unsplash.com/photos/a-blue-sky-with-white-clouds-X7vdFoPvtj0" target="_blank" rel="noreferrer">CHUTTERSNAP</a> (Unsplash License) and{" "}
          <a className="underline" href="https://commons.wikimedia.org/wiki/File:Cloud_in_a_blue_sky_WA.jpg" target="_blank" rel="noreferrer">Dinkum</a> (CC0, Wikimedia Commons).
        </p>
      </div>
      <div aria-hidden="true" className="select-none whitespace-nowrap text-center font-heading font-semibold leading-none text-ink" style={{ fontSize: "clamp(72px, 20vw, 260px)", letterSpacing: "-0.05em", marginBottom: "-0.2em", marginTop: "0.6em" }}>
        SameHere
      </div>
    </footer>
  );
}
