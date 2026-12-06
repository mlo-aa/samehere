import { describe, expect, it } from "vitest";
import { appBaseUrl } from "./appUrl";

describe("appBaseUrl: links point at the CURRENT deployment", () => {
  it("preview: the branch URL, not the per-deployment one and never production", () => {
    expect(appBaseUrl({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "app-git-feat-x.vercel.app", VERCEL_URL: "app-abc123.vercel.app" }, "https://app-abc123.vercel.app")).toBe("https://app-git-feat-x.vercel.app");
  });
  it("preview without a branch URL falls back to the deployment URL", () => {
    expect(appBaseUrl({ VERCEL_ENV: "preview", VERCEL_URL: "app-abc123.vercel.app" })).toBe("https://app-abc123.vercel.app");
  });
  it("production: the project's production domain", () => {
    expect(appBaseUrl({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "prod.example.com" }, "https://other")).toBe("https://prod.example.com");
  });
  it("locally: the request origin, or localhost", () => {
    expect(appBaseUrl({}, "http://localhost:3100")).toBe("http://localhost:3100");
    expect(appBaseUrl({})).toBe("http://localhost:3000");
  });
});
