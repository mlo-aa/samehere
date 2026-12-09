import type { Metadata } from "next";

// Private area: never indexed. Access itself is decided in the proxy (404 for anyone not on the allow-list) and again in every page and route.
export const metadata: Metadata = { title: "Metrics", robots: { index: false, follow: false, nocache: true } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
