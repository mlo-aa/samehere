import Link from "next/link";
import EmptyState from "@/components/EmptyState";

export default function NotFound() {
  return (
    <div className="page page-narrow">
      <EmptyState title="We couldn't find that page" action={<Link href="/" className="btn btn-primary">Back to the start</Link>}>
        The link may be wrong, the report may be private, or you may not have access. 404.
      </EmptyState>
    </div>
  );
}
