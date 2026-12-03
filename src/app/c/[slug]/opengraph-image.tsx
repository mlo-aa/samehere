import { ImageResponse } from "next/og";
import { loadProfileBySlug } from "@/server/publicPageLoad";

export const alt = "samehere";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Per-community social card: name and the start of the description. Text only: no figures, no logo fetch, no people.
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const r = await loadProfileBySlug(slug);
  const name = r.kind === "ok" ? r.data.orgName : "samehere";
  const line = r.kind === "ok" ? (r.data.description ?? "").slice(0, 120) : "";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "linear-gradient(135deg,#bfe3fb,#ffffff)", color: "#0b1b2b" }}>
        <div style={{ fontSize: 34, fontWeight: 600 }}>samehere</div>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div style={{ fontSize: 84, fontWeight: 700, lineHeight: 1.05, maxWidth: 1000 }}>{name.slice(0, 60)}</div>
          <div style={{ fontSize: 36, maxWidth: 1000 }}>{line}</div>
        </div>
      </div>
    ),
    size,
  );
}
