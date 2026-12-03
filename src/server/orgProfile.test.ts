import { vi } from "vitest";
vi.mock("server-only", () => ({}));
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import type { OrgContext } from "./context";
import { HttpError } from "./http";
import { removeLogo, saveLogo, saveProfile } from "./orgProfile";

const ORG = "11111111-1111-4111-8111-111111111111";
const png = () => sharp({ create: { width: 300, height: 200, channels: 3, background: "#1257a6" } }).png().toBuffer();

// A minimal fake of the Supabase client that records what was done. `rows` is how many rows an update "touches" (RLS lets none through for non-admins).
function fake(role: "admin" | "solicitante" | "lector", opts: { rows?: number; uploadError?: string; logo?: string | null } = {}) {
  const log: string[] = [];
  const supabase = {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => ({
        eq: () => ({ select: async () => { log.push(`update ${table} ${JSON.stringify(values)}`); return { data: Array.from({ length: opts.rows ?? 1 }, () => ({ id: ORG })), error: null }; } }),
      }),
    }),
    storage: { from: (bucket: string) => ({
      upload: async (path: string) => { log.push(`upload ${bucket} ${path}`); return { error: opts.uploadError ? { message: opts.uploadError } : null }; },
      remove: async (paths: string[]) => { log.push(`remove ${bucket} ${paths.join(",")}`); return { error: null }; },
    }) },
  };
  const ctx = { supabase, user: { id: "u1" }, org: { id: ORG, name: "Orbit", logo_path: opts.logo ?? null }, member: { id: "m1", role } } as unknown as OrgContext;
  return { ctx, log };
}
const status = (p: Promise<unknown>) => p.then(() => 0, (e) => (e instanceof HttpError ? e.status : -1));

describe("who may edit the profile", () => {
  it("a solicitante or lector is refused before anything is written", async () => {
    for (const role of ["solicitante", "lector"] as const) {
      const f = fake(role);
      expect(await status(saveProfile(f.ctx, { name: "Hacked" }))).toBe(403);
      expect(await status(saveLogo(f.ctx, await png()))).toBe(403);
      expect(await status(removeLogo(f.ctx))).toBe(403);
      expect(f.log).toEqual([]);
    }
  });
  it("an admin saves name and description (normalized); invalid input is a 400 and writes nothing", async () => {
    const f = fake("admin");
    expect(await saveProfile(f.ctx, { name: "  Orbit  Co ", description: " hello\nworld " })).toEqual({ name: "Orbit Co", description: "hello world" });
    expect(f.log).toEqual([`update organizations {"name":"Orbit Co","description":"hello world"}`]);
    const bad = fake("admin");
    expect(await status(saveProfile(bad.ctx, { name: " " }))).toBe(400);
    expect(await status(saveProfile(bad.ctx, { name: "ok", description: "x".repeat(281) }))).toBe(400);
    expect(bad.log).toEqual([]);
  });
  it("if row level security lets no row through (not an admin after all), the save is refused", async () => {
    expect(await status(saveProfile(fake("admin", { rows: 0 }).ctx, { name: "Orbit" }))).toBe(403);
  });
});

describe("saving and removing the logo", () => {
  it("uploads the processed PNG inside the organization's folder, points the profile at it and removes the previous file", async () => {
    const f = fake("admin", { logo: `${ORG}/logo-old.png` });
    const { logoPath } = await saveLogo(f.ctx, await png());
    expect(logoPath).toMatch(new RegExp(`^${ORG}/logo-[0-9a-f]{12}\\.png$`));
    expect(f.log).toEqual([`upload org-logos ${logoPath}`, `update organizations {"logo_path":"${logoPath}"}`, `remove org-logos ${ORG}/logo-old.png`]);
  });
  it("a bad file is refused before anything is stored", async () => {
    const f = fake("admin");
    await expect(saveLogo(f.ctx, Buffer.from("<script>alert(1)</script>"))).rejects.toThrow("Use a PNG, JPG, WebP or SVG image.");
    expect(f.log).toEqual([]);
  });
  it("if the profile cannot be updated, the file just uploaded is cleaned up", async () => {
    const f = fake("admin", { rows: 0 });
    expect(await status(saveLogo(f.ctx, await png()))).toBe(403);
    expect(f.log.at(-1)).toMatch(/^remove org-logos /);
  });
  it("a failed upload stops there", async () => {
    const f = fake("admin", { uploadError: "boom" });
    expect(await status(saveLogo(f.ctx, await png()))).toBe(400);
    expect(f.log.filter((l) => l.startsWith("update"))).toEqual([]);
  });
  it("removing clears the profile first and then the file", async () => {
    const f = fake("admin", { logo: `${ORG}/logo-x.png` });
    await removeLogo(f.ctx);
    expect(f.log).toEqual([`update organizations {"logo_path":null}`, `remove org-logos ${ORG}/logo-x.png`]);
  });
});
