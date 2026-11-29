import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import EmptyState from "@/components/EmptyState";
import { PageSkeleton } from "./Skeleton";
import { ToastProvider, useToast } from "./Toaster";

function Probe() {
  const toast = useToast();
  toast.success("x"); // outside of a provider this must be a harmless no-op
  return <span>ok</span>;
}

describe("app UI kit", () => {
  it("useToast works without a provider (components never depend on it)", () => {
    expect(renderToStaticMarkup(<Probe />)).toContain("ok");
  });
  it("the toast provider renders a polite live region and its children", () => {
    const h = renderToStaticMarkup(<ToastProvider><p>child</p></ToastProvider>);
    expect(h).toContain('aria-live="polite"');
    expect(h).toContain("child");
  });
  it("skeletons announce loading to screen readers and have no real content", () => {
    const h = renderToStaticMarkup(<PageSkeleton cards={2} />);
    expect(h).toContain('role="status"');
    expect(h).toContain("Loading...");
    expect(h).toContain("skeleton");
  });
  it("empty and error states keep their titles, and errors are announced", () => {
    expect(renderToStaticMarkup(<EmptyState title="No requests yet">Body</EmptyState>)).toContain("No requests yet");
    expect(renderToStaticMarkup(<EmptyState tone="error" title="Oops" />)).toContain('role="alert"');
  });
});
