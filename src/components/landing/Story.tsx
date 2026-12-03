"use client";

import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n/client";
import type { T } from "@/i18n";
import Reveal from "./Reveal";
import { ApprovalsMock, BalanceMock, PayMock, ReportMock, RequestMock } from "./StoryMocks";

const steps = (t: T) => [
  { n: "01", title: t("The community receives USDC"), body: t("Sponsors send USDC to the shared account. Each deposit shows up on its own, ready to assign to a fund.") },
  { n: "02", title: t("Someone asks, with a receipt"), body: t("A member requests the money and attaches the receipt. AI suggests the fields; a person checks them. The file is hashed so it cannot change later.") },
  { n: "03", title: t("Two of three approve"), body: t("Admins review the request. When two of the three approve, it moves forward. Nobody decides alone.") },
  { n: "04", title: t("The payment goes out on Stellar"), body: t("Once the approvals are in, the payment is sent on Stellar. It only turns Paid after the network confirms it.") },
  { n: "05", title: t("Everything is traceable"), body: t("The report builds itself: totals, receipt fingerprints and transaction links. Public if you choose, never with files or names.") },
] as const;

// Without JavaScript nothing can pin the stage: the panels simply stack, fully drawn (the same rules as reduced motion).
const NO_JS = ".story-track{height:auto!important}.story-pin{position:static!important;height:auto!important}.story-sentinel,.story-rail{display:none!important}.story-panel{position:relative!important;inset:auto!important;opacity:1!important;visibility:visible!important;transform:none!important;margin-bottom:3.5rem}";

/**
 * Scrollytelling. A sticky stage shows one panel at a time (caption + mockup) while the page scrolls; an IntersectionObserver on
 * invisible sentinels picks the panel that crosses the middle of the screen. The mockups animate only while their panel is active.
 */
export default function Story() {
  const t = useT();
  const list = steps(t);
  const [active, setActive] = useState(0);
  const sentinels = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.i));
    }, { rootMargin: "-50% 0px -50% 0px" });
    sentinels.current.forEach((el) => el && io.observe(el));
    return () => io.disconnect();
  }, []);

  const mocks = [<BalanceMock key="b" active={active === 0} />, <RequestMock key="r" />, <ApprovalsMock key="a" />, <PayMock key="p" />, <ReportMock key="t" />];
  return (
    <section id="how" aria-labelledby="how-title" className="field mx-3 mt-24 rounded-[2rem] sm:mx-6">
      <noscript><style>{NO_JS}</style></noscript>
      <div aria-hidden="true" className="field-bg" />
      <div className="mx-auto w-full max-w-5xl px-6 pt-20 sm:pt-28">
        <Reveal><p className="label">{t("How it works")}</p></Reveal>
        <Reveal delay={80}><h2 id="how-title" className="mt-3 max-w-2xl text-4xl sm:text-5xl">{t("From the first deposit to a verified payment.")}</h2></Reveal>
      </div>
      <div className="mx-auto w-full max-w-5xl px-6 pb-16">
        {/* The accessible version: every step as plain text, in order. The animated stage below is decoration for sighted users. */}
        <ol className="sr-only">{list.map((s) => <li key={s.n}><b>{s.title}</b>. {s.body}</li>)}</ol>
        <div className="story-track mt-10" style={{ "--n": list.length } as React.CSSProperties}>
          {list.map((s, i) => <div key={s.n} ref={(el) => { sentinels.current[i] = el; }} data-i={i} className="story-sentinel" style={{ "--i": i } as React.CSSProperties} aria-hidden="true" />)}
          <div className="story-pin" aria-hidden="true">
            {list.map((s, i) => (
              <div key={s.n} className="story-panel" data-state={i === active ? "active" : i < active ? "past" : "next"}>
                <div className="story-caption flex flex-col gap-3">
                  <div className="story-rail" aria-hidden="true">{list.map((x, j) => <i key={x.n} data-on={j === active} />)}<span className="label ml-2">{s.n} / 0{list.length}</span></div>
                  <h3 className="text-3xl sm:text-4xl">{s.title}</h3>
                  <p className="max-w-md text-lg text-ink">{s.body}</p>
                </div>
                <div className="story-stage">{mocks[i]}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
