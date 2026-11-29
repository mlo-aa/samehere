"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import FlowDiagram from "./FlowDiagram";
import Reveal from "./Reveal";
import { OrgMock, PayMock, ReceiptMock } from "./mocks";

const STEPS = [
  { n: "01", title: "Create the organization", body: "Start from a Solana multisig your admins already share, for example 2 of 3. Funds sit in that account, never with one person.", Mock: OrgMock },
  { n: "02", title: "Request spending with a receipt", body: "Upload the receipt. AI reads the provider, amount, date and category as a suggestion you can edit. The file is hashed so it cannot change later.", Mock: ReceiptMock },
  { n: "03", title: "Approve and pay in USDC", body: "Admins approve the proposal. When it reaches the threshold it is executed, and we mark it paid only after checking the payment on-chain.", Mock: PayMock },
] as const;

/** Scrollytelling: the steps scroll on the left while the matching screen stays pinned on the right (large screens). On phones each step carries its own screen. */
export default function HowItWorks() {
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
    <section id="how" aria-labelledby="how-title" className="relative isolate mx-3 overflow-clip rounded-[2rem] text-white sm:mx-6">
      <Image src="/images/sky-2.jpg" alt="" fill sizes="100vw" quality={60} className="-z-20 object-cover" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-gradient-to-b from-ocean-900/85 via-ocean-900/70 to-ocean-900/90" />
      <div aria-hidden="true" className="absolute -right-24 top-1/3 -z-10 h-96 w-96 rounded-full bg-lime/15 blur-3xl" />
      <div className="mx-auto w-full max-w-5xl px-6 py-20 sm:py-28">
        <Reveal><p className="label !text-lime">How it works</p></Reveal>
        <Reveal delay={80}><h2 id="how-title" className="mt-3 max-w-xl text-4xl sm:text-5xl">From a receipt to a verified payment in three steps.</h2></Reveal>
        <div className="mt-14 grid gap-10 lg:grid-cols-[1fr_1fr] lg:gap-16">
          <div>
          <div className="glass sticky top-3 z-20 mb-8 rounded-2xl bg-ocean-900/75 px-3 py-3 text-white lg:hidden"><FlowDiagram active={active} /></div>
          <ol className="flex flex-col gap-10 lg:gap-0">
            {STEPS.map((s, i) => (
              <li key={s.n} ref={(el) => { refs.current[i] = el; }} data-step={i} className="flex flex-col gap-5 lg:min-h-[70vh] lg:justify-center">
                <div className={`transition-opacity duration-500 ${i === active ? "lg:opacity-100" : "lg:opacity-40"}`}>
                  <span className="font-mono text-sm tracking-widest text-lime">{s.n}</span>
                  <h3 className="mt-2 text-3xl">{s.title}</h3>
                  <p className="mt-3 max-w-md text-lg text-white/85">{s.body}</p>
                </div>
                <div className="lg:hidden"><Reveal mountOnView><s.Mock /></Reveal></div>
              </li>
            ))}
          </ol>
          </div>
          <div className="hidden lg:block">
            <div className="sticky top-24 flex h-[70vh] items-center">
              <div className="relative flex w-full flex-col gap-8">
                <div className="glass rounded-3xl px-6 py-5 text-white"><FlowDiagram active={active} /></div>
                <div aria-hidden="true" className="glow-lime absolute inset-x-[-12px] bottom-[-12px] h-[60%] rounded-[2rem] opacity-60" />
                <div key={active} className="relative"><Active /></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
