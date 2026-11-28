"use client";

import EmptyState from "@/components/EmptyState";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
      <EmptyState tone="error" title="Something went wrong" action={<button onClick={reset} className="rounded-full bg-lime px-5 py-3 font-medium text-ink">Try again</button>}>
        Nothing was lost: payments only count as paid after the server verifies them on-chain.{error.digest ? ` Reference ${error.digest}.` : ""}
      </EmptyState>
    </div>
  );
}
