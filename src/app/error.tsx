"use client";

import EmptyState from "@/components/EmptyState";
import { useT } from "@/i18n/client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT();
  return (
    <div className="page page-narrow">
      <EmptyState tone="error" title={t("Something went wrong")} action={<button onClick={reset} className="btn btn-primary">{t("Try again")}</button>}>
        {t("Nothing was lost: payments only count as paid after the server verifies them on-chain.")}{error.digest ? ` ${t("Reference {ref}.", { ref: error.digest })}` : ""}
      </EmptyState>
    </div>
  );
}
