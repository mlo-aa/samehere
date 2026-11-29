"use client";

import { usePathname } from "next/navigation";

/** Fades the content of an organization screen in on navigation (not the tabs, not the landing). Keyed by path so it replays per page. */
export default function OrgFade({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return <div key={path} className="page-enter flex flex-1 flex-col">{children}</div>;
}
