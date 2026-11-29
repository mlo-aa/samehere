"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function OrgNav({ orgId }: { orgId: string }) {
  const path = usePathname();
  const tabs = [
    { href: `/orgs/${orgId}`, label: "Overview", on: path === `/orgs/${orgId}` || path.startsWith(`/orgs/${orgId}/invite`) },
    { href: `/orgs/${orgId}/incomes`, label: "Incomes and funds", on: path.startsWith(`/orgs/${orgId}/incomes`) || path.startsWith(`/orgs/${orgId}/funds`) },
    { href: `/orgs/${orgId}/expenses`, label: "Requests", on: path.startsWith(`/orgs/${orgId}/expenses`) },
  ];
  return (
    <nav aria-label="Organization" className="mx-auto w-full max-w-2xl overflow-x-auto px-5 pt-3 sm:px-6 [scrollbar-width:none]">
      <ul className="flex w-max gap-1 rounded-full border border-stone bg-white p-1 shadow-sm">
        {tabs.map((t) => <li key={t.href}><Link href={t.href} aria-current={t.on ? "page" : undefined} className="nav-tab block whitespace-nowrap">{t.label}</Link></li>)}
      </ul>
    </nav>
  );
}
