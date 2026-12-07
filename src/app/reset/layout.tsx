import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui/Skeleton";
import Localized from "@/i18n/Localized";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={<PageSkeleton narrow />}><Localized>{children}</Localized></Suspense>;
}
