import type { MetadataRoute } from "next";
import { SITE_URL } from "@/config/brand";

// The private metrics page is never indexed. (It also answers 404 to everyone who is not on the allow-list.)
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/admin/"] }], host: SITE_URL };
}
