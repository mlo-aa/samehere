"use client";

import Link from "next/link";
import EmptyState from "@/components/EmptyState";
import { useT } from "@/i18n/client";

export default function NotFound() {
  const t = useT();
  return (
    <div className="page page-narrow">
      <EmptyState title={t("We couldn't find that page")} action={<Link href="/" className="btn btn-primary">{t("Back to the start")}</Link>}>
        {t("The link may be wrong, the report may be private, or access may be missing. 404.")}
      </EmptyState>
    </div>
  );
}
