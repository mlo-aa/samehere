import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui/Skeleton";
import Localized from "@/i18n/Localized";

// The language comes from the visitor's cookie / browser: the client components below read it from this provider.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageSkeleton narrow />}><Localized>{children}</Localized></Suspense>;
}
