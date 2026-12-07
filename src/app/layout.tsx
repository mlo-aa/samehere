import type { Metadata, Viewport } from "next";
import { DM_Mono, DM_Sans, Inter_Tight } from "next/font/google";
import AppHeader from "@/components/AppHeader";
import PwaSetup from "@/components/PwaSetup";
import PointerFx from "@/components/PointerFx";
import { ToastProvider } from "@/components/ui/Toaster";
import { PasskeyWalletProvider } from "@/chain/stellar/passkey/PasskeyWallet";
import WalletDialog from "@/components/WalletDialog";
import { BRAND, SITE_URL } from "@/config/brand";
import { openGraphBase } from "@/config/seo";
import { THEME_COLOR } from "./manifest";
import "./globals.css";

const interTight = Inter_Tight({ variable: "--font-inter-tight", subsets: ["latin"], weight: ["500", "600", "700"] });
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"] });
const dmMono = DM_Mono({ variable: "--font-dm-mono", subsets: ["latin"], weight: ["400", "500"] });

export const viewport: Viewport = { themeColor: THEME_COLOR, width: "device-width", initialScale: 1 };

export const metadata: Metadata = {
  applicationName: BRAND.name,
  appleWebApp: { capable: true, title: BRAND.name, statusBarStyle: "default" },
  icons: { apple: "/icons/apple-touch-icon.png" },
  metadataBase: new URL(SITE_URL),
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  description: BRAND.tagline,
  openGraph: openGraphBase,
  twitter: { card: "summary_large_image", title: BRAND.name, description: BRAND.tagline },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${interTight.variable} ${dmSans.variable} ${dmMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <PointerFx />
        <ToastProvider>
          <PasskeyWalletProvider>
          <AppHeader />
          {/* The only <main> of the app: pages render a <div>, so two pages that coexist during a navigation never give two landmarks. */}
          <PwaSetup />
          <main className="flex flex-1 flex-col">{children}</main>
          <WalletDialog />
          </PasskeyWalletProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
