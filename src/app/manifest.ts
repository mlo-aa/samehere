import type { MetadataRoute } from "next";
import { BRAND } from "@/config/brand";

// Colors come from the design tokens (src/styles/tokens.css): --color-sky-100 and --color-ink.
export const THEME_COLOR = "#dceaf7";
export const BACKGROUND_COLOR = "#dceaf7";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: BRAND.name, short_name: BRAND.name, description: BRAND.tagline,
    id: "/", start_url: "/app", scope: "/", display: "standalone", orientation: "portrait",
    theme_color: THEME_COLOR, background_color: BACKGROUND_COLOR,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
