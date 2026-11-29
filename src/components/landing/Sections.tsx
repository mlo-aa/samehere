// Landing sections. Photos are decorative backgrounds (alt=""), always under an overlay so text stays readable.
// No technology badges over the hero: the stack is mentioned once, quietly, near the footer.
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import LangToggle from "@/components/LangToggle";
import type { T } from "@/i18n";
import { Shape } from "@/components/BrandShapes";
import Logo from "@/components/Logo";
import { BRAND } from "@/config/brand";
import CountUp from "./CountUp";
import HeroInteractive from "./HeroInteractive";
import PatternField from "./PatternField";
import Reveal from "./Reveal";
import ScrollText from "./ScrollText";
import Tilt from "./Tilt";

const v = (o: Record<string, string | number>) => o as unknown as React.CSSProperties;

// ---------------------------------------------------------------- hero

function HeroCards({ t }: { t: T }) {
  // Mobile: narrower cards, and the side cards keep their text away from the edge the centre card overlaps, so every visible
  // line is complete (the 3D overlap stays). Labels are small and short; "2 of 3" never splits.
  const card = "rounded-2xl bg-off p-3 text-ink shadow-[0_30px_60px_-20px_rgb(10_47_92/0.55)] md:rounded-3xl md:p-4";
  const label = "label !text-[10px] !leading-3 md:!text-xs md:!leading-4";
  return (
    <div className="stage-wrap" aria-hidden="true">
      <div className="stage">
        <div className="hcard hidden md:block" style={v({ "--x": -2, "--ax": 2, "--y": "46px" })}>
          <div className={`${card} floaty`} style={v({ animationDelay: "-2s" })}>
            <div className={label}>{t("Public report")}</div>
            <div className="mt-2 flex h-14 items-end gap-1.5">{[40, 65, 30, 80, 55].map((h, i) => <span key={i} className="flex-1 rounded-t bg-ocean-400/80" style={{ height: `${h}%` }} />)}</div>
            <div className="mt-2 text-xs text-ink-500">{t("Totals and hashes. No names.")}</div>
          </div>
        </div>
        <div className="hcard" style={v({ "--x": -1, "--ax": 1, "--y": "18px" })}>
          <div className={`${card} floaty pr-11 md:pr-4`} style={v({ animationDelay: "-4s" })}>
            <div className={label}>{t("Receipt")}</div>
            <div className="mt-1 text-xs font-semibold leading-tight tracking-tight md:text-base">{t("Venue for the community event")}</div>
            <div className="tabular mt-1 whitespace-nowrap text-sm font-semibold tracking-tight md:text-2xl">1,000 USDC</div>
            <div className="mt-1 whitespace-nowrap font-mono text-[9px] text-ink-500 md:text-[10px]">SHA-256 a4f1…9c2e</div>
          </div>
        </div>
        <div className="hcard" style={v({ "--x": 0, "--ax": 0, "--y": "0px" })}>
          <div className="floaty rounded-2xl bg-off p-3 text-ink shadow-[0_40px_80px_-20px_rgb(10_47_92/0.7)] md:rounded-3xl md:p-5">
            <div className={label}>{t("Proposal")}</div>
            <div className="tabular mt-0.5 whitespace-nowrap text-sm font-semibold md:text-lg">{t("2 of 3").replace(/ /g, "\u00a0")}</div>
            <div className="my-2 flex gap-1 md:my-3 md:gap-1.5"><Shape width={26} fill="var(--color-ink)" /><Shape width={26} fill="var(--color-ink)" /><Shape width={26} stroke="var(--color-ink)" /></div>
            <div className="rounded-full bg-ink px-3 py-1.5 text-center text-xs font-medium text-white md:text-sm">{t("Execute")}</div>
          </div>
        </div>
        <div className="hcard" style={v({ "--x": 1, "--ax": 1, "--y": "22px" })}>
          <div className={`${card} floaty pl-11 md:pl-4`} style={v({ animationDelay: "-1s" })}>
            <div className={label}>{t("Fund")}</div>
            <div className="tabular mt-1 whitespace-nowrap text-sm font-semibold tracking-tight md:text-2xl">{t("2,000 free")}</div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-sky-100"><div className="h-full w-2/3 rounded-full bg-ocean" /></div>
            <div className="mt-2 whitespace-nowrap text-[11px] text-ink-500 md:text-xs">{t("of 3,000 USDC")}</div>
          </div>
        </div>
        <div className="hcard hidden md:block" style={v({ "--x": 2, "--ax": 2, "--y": "50px" })}>
          <div className={`${card} floaty`} style={v({ animationDelay: "-3s" })}>
            <span className="inline-flex items-center gap-2 rounded-full bg-sky-100 px-3 py-1 text-xs font-medium"><Shape width={16} fill="var(--color-ink)" />{t("Paid")}</span>
            <div className="mt-3 text-sm font-medium">{t("Verified on-chain")}</div>
            <div className="mt-1 font-mono text-[10px] text-ink-500">Tx 5Ax1…7xsz</div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Hero({ actions, t }: { actions: ReactNode; t: T }) {
  return (
    <HeroInteractive className="mx-3 mt-1 rounded-[2rem] text-white sm:mx-6">
      <Image src="/images/sky-3.jpg" alt="" fill priority sizes="100vw" quality={70} className="-z-20 object-cover object-[50%_30%]" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-ocean-900/55 via-ocean-700/30 to-ocean-900/45" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(55%_45%_at_50%_26%,rgb(10_47_92/0.6),transparent_75%)]" />
      <div className="relative mx-auto flex w-full max-w-5xl flex-col items-center px-6 pb-12 pt-10 text-center sm:pt-20 md:pb-24">
        <div className="rise"><h1 style={{ fontSize: "clamp(2.7rem, 9vw, 5.5rem)", lineHeight: 1.02 }}>{t("Shared money.")}<br /><span className="text-sky-100">{t("Shared decisions.")}</span></h1></div>
        <div className="rise mt-5" style={v({ "--d": "120ms" })}><p className="mx-auto max-w-xl text-lg text-white/90 sm:text-xl">{t("A shared account for your community. Upload the receipt, your team approves, and the payment is checked on-chain.")}</p></div>
        <div className="rise mt-8 flex justify-center" style={v({ "--d": "220ms" })}>{actions}</div>
        <div className="rise mt-10 w-full md:mt-16" style={v({ "--d": "340ms" })}><HeroCards t={t} /></div>
      </div>
    </HeroInteractive>
  );
}

// ---------------------------------------------------------------- launch video

/**
 * The launch video, right after the hero. `/video/samehere-demo.mp4` and `/video/samehere-demo-poster.jpg` live in public/. No autoplay: the video
 * starts only when the visitor presses play (and it is muted by default), so it never makes sound on its own. The file is not
 * downloaded up front (`preload="metadata"` reads just the first bytes for the duration).
 */
export function DemoVideo({ t }: { t: T }) {
  return (
    <section aria-label={t("samehere demo video")} className="mx-auto w-full max-w-5xl px-6 pt-10 sm:pt-16">
      <div className="overflow-hidden rounded-[1.5rem] border border-stone bg-ink shadow-[var(--shadow-lift)] sm:rounded-[2rem]">
        <video
          className="block aspect-video w-full object-cover" controls playsInline muted preload="metadata"
          poster="/video/samehere-demo-poster.jpg" aria-label={t("samehere demo video")}
        >
          <source src="/video/samehere-demo.mp4" type="video/mp4" />
          <a href="/video/samehere-demo.mp4" className="link">{t("Download the samehere demo video")}</a>
        </video>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- statement

export function Statement({ t }: { t: T }) {
  return (
    <section aria-label={t("What samehere is")} className="mx-auto w-full max-w-4xl px-6 py-24 text-center sm:py-32">
      <Reveal><p className="label">{t("About")}</p></Reveal>
      <ScrollText
        className="mt-6 text-balance font-heading text-[clamp(1.9rem,5.2vw,3.4rem)] font-semibold leading-[1.08] tracking-[-0.04em] text-ink"
        text={t("A shared account for communities that decide together, pay with proof, and keep every cent in the open.")}
      />
    </section>
  );
}

// ---------------------------------------------------------------- bento

export function Bento({ t }: { t: T }) {
  const card = "rounded-3xl p-6";
  return (
    <section aria-labelledby="bento-title" className="mx-auto w-full max-w-5xl px-6 pb-24 sm:pb-32">
      <Reveal><h2 id="bento-title" className="max-w-xl" style={{ fontSize: "clamp(2rem, 5vw, 3rem)" }}>{t("Rules you can read. Numbers you can check.")}</h2></Reveal>
      <div className="mt-10 grid gap-3 md:grid-cols-4 md:grid-rows-[auto_auto_auto]">
        <Reveal className="md:col-span-2 md:row-span-2"><Tilt className="h-full rounded-3xl border border-stone bg-gradient-to-br from-sky-100 via-white to-sky-100/50">
          <div className={`${card} flex h-full flex-col gap-5`}>
            <div><div className="label">{t("Funds with rules")}</div><h3 className="mt-2 text-2xl">{t("A request can't spend more than the fund has free.")}</h3></div>
            <div className="mt-auto flex flex-col gap-3 rounded-2xl border border-white/70 bg-white/70 p-4 backdrop-blur">
              {[[t("Income"), 3000, "100%", "bg-ocean"], [t("Assigned to fund"), 3000, "100%", "bg-ocean-400"], [t("Pending requests"), 1000, "33%", "bg-sky"], [t("Free"), 2000, "67%", "bg-ink"]].map(([l, n, w, c], i) => (
                <div key={l as string} className="text-sm"><div className="flex justify-between"><span>{l}</span><span className="tabular font-medium">{(n as number).toLocaleString("en-US")}</span></div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-sky-100"><div className={`bar h-full rounded-full ${c}`} style={v({ "--w": w as string, "--d": `${i * 120}ms` })} /></div></div>
              ))}
            </div>
          </div>
        </Tilt></Reveal>

        <Reveal delay={80}><Tilt className="h-full rounded-3xl bg-gradient-to-br from-ocean-900 to-ocean text-white">
          <div className={`${card} flex h-full min-h-44 flex-col justify-between`}>
            <div className="text-5xl font-semibold tracking-tight"><CountUp to={100} suffix="%" /></div>
            <p className="text-sm text-white/85">{t("of requests marked Paid were verified on the blockchain first.")}</p>
          </div>
        </Tilt></Reveal>

        <Reveal delay={140}><Tilt className="h-full rounded-3xl bg-lime text-ink">
          <div className={`${card} flex h-full min-h-44 flex-col justify-between`}>
            <div className="text-5xl font-semibold tracking-tight"><CountUp to={256} /></div>
            <p className="text-sm">{t("bit SHA-256 fingerprint on every receipt. Change a byte and it no longer matches.")}</p>
          </div>
        </Tilt></Reveal>

        <Reveal delay={100} className="md:col-span-2"><Tilt className="h-full rounded-3xl border border-white/60 bg-gradient-to-br from-white to-sky-100">
          <div className={`${card} flex h-full flex-col gap-4`}>
            <div><div className="label">{t("AI that only suggests")}</div><h3 className="mt-2 text-2xl">{t("Reads the receipt. Never acts on it.")}</h3></div>
            <div className="rounded-2xl border border-white/80 bg-white/70 p-3 text-sm backdrop-blur">
              {[[t("Provider"), "Venue Demo SA"], [t("Amount"), "1,000 USDC"], [t("Category"), t("venue")]].map(([k, val]) => <div key={k} className="flex justify-between border-b border-stone py-1.5 last:border-0"><span className="label">{k}</span><span className="font-medium">{val}</span></div>)}
              <div className="pt-2 text-xs text-ink-500">{t("Pre-filled. A person checks it and can edit it.")}</div>
            </div>
          </div>
        </Tilt></Reveal>

        <Reveal delay={60}><Tilt className="h-full rounded-3xl border border-stone bg-off">
          <div className={`${card} flex h-full min-h-40 flex-col justify-between`}>
            <div className="text-5xl font-semibold tracking-tight"><CountUp to={8} /></div>
            <p className="text-sm text-ink-500">{t("expense categories keep reports readable.")}</p>
          </div>
        </Tilt></Reveal>

        <Reveal delay={120}><Tilt className="h-full rounded-3xl bg-ink text-white">
          <div className={`${card} flex h-full min-h-40 flex-col justify-between`}>
            <div className="text-5xl font-semibold tracking-tight"><CountUp to={3} /></div>
            <p className="text-sm text-white/80">{t("roles: admins decide, requesters ask, readers follow along.")}</p>
          </div>
        </Tilt></Reveal>

        <Reveal delay={160} className="md:col-span-2"><Tilt className="h-full rounded-3xl border border-stone bg-gradient-to-br from-sky-100 via-white to-sky-100">
          <div className={`${card} flex h-full flex-col gap-3`}>
            <div className="label">{t("Public report")}</div>
            <h3 className="text-2xl">{t("A read-only page for the community.")}</h3>
            <p className="text-sm text-ink-500">{t("Totals, categories, transaction links and receipt hashes. Never receipt files, names or concepts. Off until an admin turns it on.")}</p>
          </div>
        </Tilt></Reveal>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- pattern + three ideas

const GRAD = (id: string) => (
  <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="var(--color-ocean)" /><stop offset="1" stopColor="var(--color-sky)" /></linearGradient></defs>
);
const ideas = (t: T) => [
  { t: t("No one holds the money alone"), d: t("Funds live in a multisig. Every payment needs the approvals the group agreed on."), g: (
    <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">{GRAD("g1")}<path d="M6 58 L6 30 Q6 24 12 22 L52 6 Q58 4 58 10 L58 52 Q58 58 52 58 Z" fill="url(#g1)" /></svg>) },
  { t: t("Every expense has a receipt"), d: t("The file is hashed with SHA-256 and kept private. What was approved is what gets paid."), g: (
    <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">{GRAD("g2")}<circle cx="32" cy="32" r="26" fill="none" stroke="url(#g2)" strokeWidth="14" /></svg>) },
  { t: t("Paid means proven"), d: t("A request only turns Paid after the server verifies the transfer on the blockchain."), g: (
    <svg viewBox="0 0 64 64" width="56" height="56" aria-hidden="true">{GRAD("g3")}<path d="M24 4h16v20h20v16H40v20H24V40H4V24h20z" fill="url(#g3)" /></svg>) },
];

export function IdeasWithPattern({ t }: { t: T }) {
  return (
    <section aria-labelledby="ideas-title" className="pb-10">
      <PatternField className="mx-3 rounded-[2rem] bg-gradient-to-b from-ocean-900 via-ocean to-off sm:mx-6">
        <div className="mx-auto flex min-h-[26rem] w-full max-w-4xl flex-col items-center justify-center px-6 pb-40 pt-28 text-center text-white">
          <Reveal><h2 id="ideas-title" className="text-balance" style={{ fontSize: "clamp(2.3rem, 7vw, 4.5rem)", lineHeight: 1.02 }}>{t("On what to expect")}</h2></Reveal>
          <Reveal delay={100}><p className="mt-4 max-w-md text-lg text-white/85">{t("Run shared funds the way a good treasurer would, without the spreadsheet.")}</p></Reveal>
        </div>
      </PatternField>
      <ul className="mx-auto -mt-16 grid w-full max-w-5xl gap-10 px-6 md:grid-cols-3">
        {ideas(t).map((i, n) => (
          <li key={i.t}><Reveal delay={n * 110}>
            <div className="flex flex-col gap-4">{i.g}<h3 className="text-xl">{i.t}</h3><p className="text-ink-500">{i.d}</p></div>
          </Reveal></li>
        ))}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------- security

const safe = (t: T) => [
  { t: t("Not custody"), d: t("samehere never holds the funds. They sit in the organization's own multisig.") },
  { t: t("AI cannot act"), d: t("The model has no tools. Its output is validated and only ever fills a form for a person to confirm.") },
  { t: t("Receipts are tamper-evident"), d: t("Files are private and hashed. Change a byte and the hash no longer matches.") },
  { t: t("Public by choice"), d: t("Reports are private until an admin turns them on, and they never show receipt files or people.") },
];

export function Security({ t }: { t: T }) {
  return (
    <section id="security" aria-labelledby="security-title" className="relative isolate mx-3 mt-24 overflow-hidden rounded-[2rem] sm:mx-6">
      <Image src="/images/sky-1.jpg" alt="" fill sizes="100vw" quality={60} className="-z-20 object-cover" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-white/10 to-off/55" />
      <div className="mx-auto grid w-full max-w-5xl gap-10 px-6 py-20 sm:py-28 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="flex flex-col gap-4">
          <Reveal><p className="label !text-ink">{t("Security and transparency")}</p></Reveal>
          <Reveal delay={80}><h2 id="security-title" style={{ fontSize: "clamp(2rem, 5vw, 3rem)" }}>{t("Trust that you can check.")}</h2></Reveal>
          <Reveal delay={160}><p className="max-w-md text-lg text-ink">{t("Everything important is verifiable: approvals and payments live on the blockchain, and receipts carry a fingerprint.")}</p></Reveal>
          <Reveal delay={240}><p className="w-fit rounded-2xl bg-white/80 px-4 py-3 text-sm text-ink backdrop-blur"><b>{t("Heads up:")}</b> {t("this is a devnet demo. No real money moves, and it is not tax or accounting advice.")}</p></Reveal>
        </div>
        <ul className="grid gap-3 sm:grid-cols-2">
          {safe(t).map((s, i) => (
            <li key={s.t}><Reveal delay={i * 90} className="h-full">
              <Tilt className="h-full rounded-3xl border border-white/70 bg-white/80 shadow-xl backdrop-blur-md">
                <div className="h-full p-5"><h3 className="text-lg">{s.t}</h3><p className="mt-2 text-sm text-ink-500">{s.d}</p></div>
              </Tilt>
            </Reveal></li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- stack (quiet), cta, footer

export function Stack({ t }: { t: T }) {
  return (
    <section aria-label={t("Under the hood")} className="mx-auto w-full max-w-5xl px-6 pt-20">
      <p className="label">{t("Under the hood")}</p>
      <p className="mt-3 font-mono text-sm text-ink-500">Solana devnet <span aria-hidden="true">/</span> Squads v4 multisig <span aria-hidden="true">/</span> USDC <span aria-hidden="true">/</span> Supabase <span aria-hidden="true">/</span> Next.js</p>
    </section>
  );
}

export function FinalCta({ actions, t }: { actions: ReactNode; t: T }) {
  return (
    <section aria-labelledby="cta-title" className="mx-3 mt-16 sm:mx-6">
      <PatternField className="rounded-[2rem] bg-gradient-to-b from-ocean to-ocean-900 text-white">
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-6 py-24 text-center sm:py-32">
          <Reveal><h2 id="cta-title" className="text-balance" style={{ fontSize: "clamp(2.2rem, 6vw, 3.75rem)", lineHeight: 1.02 }}>{t("Start your shared account.")}</h2></Reveal>
          <Reveal delay={80}><p className="max-w-md text-lg text-white/85">{t("Create an account, set up your organization and make your first request in minutes.")}</p></Reveal>
          <Reveal delay={160}>{actions}</Reveal>
        </div>
      </PatternField>
    </section>
  );
}

export function SiteFooter({ t }: { t: T }) {
  return (
    <footer className="relative mt-16 overflow-hidden">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Logo size={22} />
          <nav aria-label={t("Footer")} className="flex flex-wrap gap-5 text-sm">
            <Link href="#how" className="underline-offset-4 hover:underline">{t("How it works")}</Link>
            <Link href="#security" className="underline-offset-4 hover:underline">{t("Security")}</Link>
            <Link href="/docs" className="underline-offset-4 hover:underline">{t("Docs")}</Link>
            <a href="https://x.com/trysamehere" target="_blank" rel="noreferrer noopener" className="underline-offset-4 hover:underline">X</a>
            <Link href="/login" className="underline-offset-4 hover:underline">{t("Sign in")}</Link>
            <LangToggle landing />
          </nav>
        </div>
        <p className="max-w-2xl text-sm text-ink-500">{t(BRAND.tagline)} {t("Built for the dev3pack hackathon on Solana devnet. Not custody, not tax or accounting advice.")}</p>
        <p className="max-w-3xl text-xs text-ink-500">
          {t("Sky photos:")} <a className="underline" href="https://www.pexels.com/photo/serene-blue-sky-with-soft-white-clouds-39037835/" target="_blank" rel="noreferrer">Kaiya Inouye</a> ({t("Pexels License")}),{" "}
          <a className="underline" href="https://unsplash.com/photos/a-blue-sky-with-white-clouds-X7vdFoPvtj0" target="_blank" rel="noreferrer">CHUTTERSNAP</a> ({t("Unsplash License")}) {t("and")}{" "}
          <a className="underline" href="https://commons.wikimedia.org/wiki/File:Cloud_in_a_blue_sky_WA.jpg" target="_blank" rel="noreferrer">Dinkum</a> (CC0, Wikimedia Commons).
        </p>
      </div>
      <div aria-hidden="true" className="select-none whitespace-nowrap text-center font-heading font-semibold leading-none text-ink" style={{ fontSize: "clamp(72px, 20vw, 260px)", letterSpacing: "-0.05em", marginBottom: "-0.2em", marginTop: "0.6em" }}>
        samehere
      </div>
    </footer>
  );
}
