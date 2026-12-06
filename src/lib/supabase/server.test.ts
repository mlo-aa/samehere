import { beforeEach, describe, expect, it, vi } from "vitest";

// supabase-js reads the session and Date.now() as soon as a client exists. With Cache Components that must happen only at request time:
// `connection()` has to be awaited BEFORE cookies() is read and BEFORE the client is created.
const order = vi.hoisted(() => [] as string[]);
vi.mock("next/server", () => ({ connection: async () => { order.push("connection"); } }));
vi.mock("next/headers", () => ({ cookies: async () => { order.push("cookies"); return { getAll: () => [], set: () => undefined }; } }));
vi.mock("@supabase/ssr", () => ({ createServerClient: () => { order.push("client"); return { auth: {} }; } }));
vi.mock("./env", () => ({ getSupabaseEnv: () => ({ url: "http://x.test", anonKey: "k" }) }));
const { createSupabaseServer } = await import("./server");

beforeEach(() => { order.length = 0; });

describe("createSupabaseServer", () => {
  it("goes dynamic (connection) before it reads cookies and before it creates the client", async () => {
    expect(await createSupabaseServer()).toBeTruthy();
    expect(order).toEqual(["connection", "cookies", "client"]);
  });
});
