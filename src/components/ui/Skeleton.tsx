"use client";

import { useT } from "@/i18n/client";

/** Loading placeholders that match the real layout, so the page does not jump when data arrives. */
export const Skeleton = ({ className = "" }: { className?: string }) => <div aria-hidden="true" className={`skeleton ${className}`} />;

export function SkeletonCard({ lines = 2 }: { lines?: number }) {
  return (
    <div aria-hidden="true" className="card card-pad flex flex-col gap-3">
      <Skeleton className="h-4 w-1/3" />
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} className={`h-3 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />)}
    </div>
  );
}

/** A whole page: back link, title, and a few cards. `narrow` for the forms. */
export function PageSkeleton({ cards = 3, narrow = false }: { cards?: number; narrow?: boolean }) {
  const t = useT();
  return (
    <div role="status" aria-label={t("Loading")} className={`page ${narrow ? "page-narrow" : ""}`}>
      <Skeleton className="h-3 w-24" />
      <Skeleton className="h-10 w-3/4" />
      <div className="flex flex-col gap-3">{Array.from({ length: cards }, (_, i) => <SkeletonCard key={i} lines={i % 2 ? 3 : 2} />)}</div>
      <span className="sr-only">{t("Loading...")}</span>
    </div>
  );
}
