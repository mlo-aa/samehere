"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import FlowDiagram from "./FlowDiagram";
import { useT } from "@/i18n/client";
import type { T } from "@/i18n";
import Reveal from "./Reveal";
import { OrgMock, PayMock, ReceiptMock } from "./mocks";

const steps = (t: T) => [
  { n: "01", title: t("Create the organization"), body: t("Start from a Solana multisig the admins already share, for example 2 of 3. Funds sit in that account, never with one person."), Mock: OrgMock },
  { n: "02", title: t("Request spending with a receipt"), body: t("Upload the receipt. AI reads the provider, amount, date and category as a suggestion that can be edited. The file is hashed so it cannot change later."), Mock: ReceiptMock },
  { n: "03", title: t("Approve and pay in USDC"), body: t("Admins approve the proposal. When it reaches the threshold it is executed, and it is marked paid only after the payment is checked on-chain."), Mock: PayMock },
] as const;

/** Scrollytelling: the steps scroll on the left while the matching screen stays pinned on the right (large screens). On phones each step carries its own screen. */
export default function HowItWorks() {
  const t = useT();
  const STEPS = steps(t);
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
    }, { rootMargin: "-45% 0px -45% 0px" }); // the step crossing the middle of the viewport is the active one
    refs.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const Active = STEPS[active].Mock;
  return (
    <section id="how" aria-labelledby="how-title" className="relative isolate mx-3 overflow-clip rounded-[2rem] text-white [clip-path:inset(0_round_2rem)] sm:mx-6">
      <Image src="/images/sky-2.jpg" alt="" fill sizes="100vw" quality={60} className="-z-20 object-cover" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-ocean-900/90 via-ocean-900/80 to-ocean-900/90" />
      <div className="mx-auto w-full max-w-5xl px-6 py-20 sm:py-28">
        <Reveal><p className="label !text-sky-100">{t("How it works")}</p></Reveal>
        <Reveal delay={80}><h2 id="how-title" className="mt-3 max-w-xl text-4xl sm:text-5xl">{t("From a receipt to a verified payment in three steps.")}</h2></Reveal>
        <div className="mt-14 grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <div>
          <div className="sticky top-[calc(var(--header-h)+0.5rem)] z-20 mb-6 rounded-2xl border border-white/15 bg-ocean-900 px-4 py-2.5 text-white lg:hidden"><FlowDiagram active={active} compact /></div>
          <ol className="flex flex-col gap-10 pb-16 lg:gap-0 lg:pb-0">
            {STEPS.map((s, i) => (
              <li key={s.n} ref={(el) => { refs.current[i] = el; }} data-step={i} className="flex flex-col gap-5 lg:min-h-[70vh] lg:justify-center">
                <div>
                  {/* Inactive steps dim only the number and title (never below opacity-70); the body text stays at full contrast. */}
                  <div className={`transition-opacity duration-500 ${i === active ? "lg:opacity-100" : "lg:opacity-70"}`}>
                    <span className="font-mono text-sm tracking-widest text-sky-100">{s.n}</span>
                    <h3 className="mt-2 text-3xl">{s.title}</h3>
                  </div>
                  <p className="mt-3 max-w-md text-lg text-white">{s.body}</p>
                </div>
                <div className="lg:hidden"><Reveal mountOnView><s.Mock /></Reveal></div>
              </li>
            ))}
          </ol>
          </div>
          <div className="hidden lg:block">
            <div className="sticky top-[calc(var(--header-h)+2rem)] flex h-[70vh] items-center">
              <div className="relative flex w-full flex-col gap-8">
                <div className="glass rounded-3xl px-6 py-5 text-white"><FlowDiagram active={active} /></div>
                <div key={active} className="relative"><Active /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
