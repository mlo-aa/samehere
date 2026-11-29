import type { Metadata } from "next";
import { BRAND } from "./brand";

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/** Open Graph fields shared by the whole site. `og:url` and the canonical link are set only on the home page (see src/app/page.tsx). */
export const openGraphBase: OpenGraph = {
  siteName: BRAND.name,
  type: "website",
  locale: "en_US",
  title: BRAND.name,
  description: BRAND.tagline,
  images: [{ url: "/images/sky-3.jpg", width: 2000, height: 1500, alt: "A blue sky with a soft white cloud" }],
};
