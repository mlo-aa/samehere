import type { Metadata } from "next";
import { DM_Mono, DM_Sans, Inter_Tight } from "next/font/google";
import AppHeader from "@/components/AppHeader";
import "./globals.css";

const interTight = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin"], weight: ["500", "600", "700"] });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });
const dmMono = DM_Mono({ variable: "--font-dm-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: { default: "SameHere", template: "%s · SameHere" },
  description: "Shared money. Shared decisions.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${interTight.variable} ${dmSans.variable} ${dmMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <AppHeader />
        {/* The only <main> of the app: pages render a <div>, so two pages that coexist during a navigation never give two landmarks. */}
        <main className="flex flex-1 flex-col">{children}</main>
      </body>
    </html>
  );
}
