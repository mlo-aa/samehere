import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Cavos console environment: production only on Vercel production; previews and local use development. (VERCEL_ENV is not visible to the browser.)
  env: { NEXT_PUBLIC_CAVOS_ENV: process.env.VERCEL_ENV === "production" ? "production" : "development" },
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
