import { describe, expect, it } from "vitest";
import { appBaseUrl, inviteLinkBase } from "./appUrl";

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

describe("inviteLinkBase: a link an admin shares points where the admin is, not at the protected branch alias", () => {
  it("preview: the origin of the request, never the per-branch alias (it asks for a Vercel login)", () => {
    expect(inviteLinkBase({ VERCEL_ENV: "preview", VERCEL_BRANCH_URL: "app-git-feat-x.vercel.app", VERCEL_URL: "app-abc123.vercel.app" }, "https://app-abc123.vercel.app")).toBe("https://app-abc123.vercel.app");
  });
  it("production: NEXT_PUBLIC_APP_URL first, then the production domain, then the request", () => {
    expect(inviteLinkBase({ VERCEL_ENV: "production", NEXT_PUBLIC_APP_URL: "https://samehere.example", VERCEL_PROJECT_PRODUCTION_URL: "prod.example.com" }, "https://other")).toBe("https://samehere.example");
    expect(inviteLinkBase({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "prod.example.com" }, "https://other")).toBe("https://prod.example.com");
    expect(inviteLinkBase({ VERCEL_ENV: "production" }, "https://other")).toBe("https://other");
  });
  it("locally: the request origin, or localhost", () => {
    expect(inviteLinkBase({}, "http://localhost:3100")).toBe("http://localhost:3100");
    expect(inviteLinkBase({})).toBe("http://localhost:3000");
  });
});
