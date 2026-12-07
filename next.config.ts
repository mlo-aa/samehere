import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Cavos console environment: production only on Vercel production; previews and local use development. (VERCEL_ENV is not visible to the browser.)
  env: {
    NEXT_PUBLIC_CAVOS_ENV: process.env.VERCEL_ENV === "production" ? "production" : "development",
    // "preview" | "production" | "development" | "" (local): lets previews show wallet debugging details on screen (never in production).
    // Which commit this build is (shown in the wallet diagnostics panel of the Cavos development environment only).
    NEXT_PUBLIC_BUILD_SHA: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7),
    NEXT_PUBLIC_DEPLOY_ENV: process.env.VERCEL_ENV ?? "",
    // Where emailed links must point (same rule as src/lib/appUrl.ts): the branch URL on a preview, the production domain in production, "" locally.
    NEXT_PUBLIC_APP_BASE_URL: process.env.VERCEL_ENV === "preview" && (process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL) ? `https://${process.env.VERCEL_BRANCH_URL || process.env.VERCEL_URL}`
      : process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "",
  },
  cacheComponents: true,
  partialPrefetching: true,
  images: { formats: ["image/avif", "image/webp"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
