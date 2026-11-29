import type { Metadata } from "next";
import LandingPage from "@/components/landing/LandingPage";
import { openGraphBase } from "@/config/seo";

// `/` is rewritten by the proxy to /l/en or /l/es (cookie or browser language); signed-in people are sent to /app.
// Only the home page declares the canonical link and og:url (the rest of the site is behind sign-in or is a shared report).
export const metadata: Metadata = { alternates: { canonical: "/" }, openGraph: { ...openGraphBase, url: "/" } };

export default function Home() {
  return <LandingPage locale="en" />;
}
