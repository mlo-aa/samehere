"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { TourButton } from "@/components/Tour";
import OrgAvatar from "@/components/OrgAvatar";
import { useT } from "@/i18n/client";

/** Sidebar on large screens, a scrolling row of tabs on phones. Presentation only: it reads no data. */
export default function OrgSidebar({ orgId, orgName, isAdmin, logoUrl }: { orgId: string; orgName: string; isAdmin: boolean; logoUrl?: string | null }) {
  const t = useT();
  const path = usePathname();
  const base = `/orgs/${orgId}`;
  const nav = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false); // is there more to scroll to on the right? (phones only)
  useEffect(() => {
    const el = nav.current;
    if (!el) return;
    el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ inline: "center", block: "nearest" });
    const measure = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    const first = requestAnimationFrame(measure); // after the scroll above, outside the effect body
    el.addEventListener("scroll", measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => { cancelAnimationFrame(first); el.removeEventListener("scroll", measure); ro.disconnect(); };
  }, [path]);
  const items = [
    { href: "/app", label: t("All organizations"), on: false, phoneOnly: true },
    { href: base, label: t("Overview"), on: path === base },
    { href: `${base}/incomes`, label: t("Incomes and funds"), on: path.startsWith(`${base}/incomes`) || path.startsWith(`${base}/funds`) },
    { href: `${base}/expenses`, label: t("Requests"), on: path.startsWith(`${base}/expenses`) },
    ...(isAdmin ? [{ href: `${base}/dashboard`, label: t("Finance"), on: path.startsWith(`${base}/dashboard`) }] : []),
    ...(isAdmin ? [{ href: `${base}/invite`, label: t("Invitations"), on: path.startsWith(`${base}/invite`) }] : []),
    ...(isAdmin ? [{ href: `${base}/settings`, label: t("Community settings"), on: path.startsWith(`${base}/settings`) }] : []),
  ];
  return (
    <aside className="app-side" aria-label={t("Organization")}>
      <div className="hidden items-center gap-3 lg:flex">
        <OrgAvatar name={orgName} src={logoUrl} />
        <div className="min-w-0"><div className="label">{t("Organization")}</div><div className="truncate font-semibold tracking-tight">{orgName}</div></div>
      </div>
      <div className="relative min-w-0">
        <nav ref={nav} className="app-side-nav" aria-label={orgName}>
          <ul>
            {items.map((i) => <li key={i.href} className={"phoneOnly" in i ? "lg:hidden" : undefined}><Link href={i.href} aria-current={i.on ? "page" : undefined} className="nav-tab block whitespace-nowrap">{i.label}</Link></li>)}
          </ul>
        </nav>
        {more && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-off to-transparent lg:hidden" />}
      </div>
      <div className="mt-auto hidden flex-col gap-2 border-t border-stone pt-4 text-sm lg:flex">
        <Link href="/app" className="back-link">{t("All organizations")}</Link>
        <TourButton className="w-fit text-left text-ink-500 underline underline-offset-4 hover:text-ink" />
      </div>
    </aside>
  );
}
