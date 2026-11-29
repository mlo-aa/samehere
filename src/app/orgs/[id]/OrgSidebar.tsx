"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { TourButton } from "@/components/Tour";
import { Shape } from "@/components/BrandShapes";
import { useT } from "@/i18n/client";

/** Sidebar on large screens, a scrolling row of tabs on phones. Presentation only: it reads no data. */
export default function OrgSidebar({ orgId, orgName, isAdmin }: { orgId: string; orgName: string; isAdmin: boolean }) {
  const t = useT();
  const path = usePathname();
  const base = `/orgs/${orgId}`;
  const items = [
    { href: base, label: t("Overview"), on: path === base },
    { href: `${base}/incomes`, label: t("Incomes and funds"), on: path.startsWith(`${base}/incomes`) || path.startsWith(`${base}/funds`) },
    { href: `${base}/expenses`, label: t("Requests"), on: path.startsWith(`${base}/expenses`) },
    ...(isAdmin ? [{ href: `${base}/invite`, label: t("Invitations"), on: path.startsWith(`${base}/invite`) }] : []),
  ];
  return (
    <aside className="app-side" aria-label={t("Organization")}>
      <div className="hidden items-center gap-3 lg:flex">
        <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white shadow-sm"><Shape width={24} fill="var(--color-ocean)" /></span>
        <div className="min-w-0"><div className="label">{t("Organization")}</div><div className="truncate font-semibold tracking-tight">{orgName}</div></div>
      </div>
      <nav className="app-side-nav" aria-label={orgName}>
        <ul>
          {items.map((i) => <li key={i.href}><Link href={i.href} aria-current={i.on ? "page" : undefined} className="nav-tab block whitespace-nowrap">{i.label}</Link></li>)}
        </ul>
      </nav>
      <div className="mt-auto hidden flex-col gap-2 border-t border-stone pt-4 text-sm lg:flex">
        <Link href="/app" className="back-link">{t("All organizations")}</Link>
        <TourButton className="w-fit text-left text-ink-500 underline underline-offset-4 hover:text-ink" />
      </div>
    </aside>
  );
}
