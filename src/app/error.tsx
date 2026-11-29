"use client";

import EmptyState from "@/components/EmptyState";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="page page-narrow">
      <EmptyState tone="error" title="Something went wrong" action={<button onClick={reset} className="btn btn-primary">Try again</button>}>
        Nothing was lost: payments only count as paid after the server verifies them on-chain.{error.digest ? ` Reference ${error.digest}.` : ""}
      </EmptyState>
    </div>
  );
}
