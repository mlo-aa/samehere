import Link from "next/link";
import EmptyState from "@/components/EmptyState";

export default function NotFound() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 p-6">
      <EmptyState title="We couldn't find that page" action={<Link href="/" className="rounded-full bg-lime px-5 py-3 font-medium text-ink">Back to the start</Link>}>
        The link may be wrong, the report may be private, or you may not have access. 404.
      </EmptyState>
    </div>
  );
}
