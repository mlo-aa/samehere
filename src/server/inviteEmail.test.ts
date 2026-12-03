import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const { sendInviteEmail, inviteEmailEnabled } = await import("./inviteEmail");
const env = { RESEND_API_KEY: "k", INVITE_EMAIL_FROM: "samehere <hi@x.co>" } as unknown as NodeJS.ProcessEnv;
const input = { to: "a@b.co", org: "Casa <b>", link: "https://x/invite/T", locale: "es" as const };

describe("invite email", () => {
  it("is off unless both env vars exist, and then never calls the network", async () => {
    const f = vi.fn();
    expect(inviteEmailEnabled({} as NodeJS.ProcessEnv)).toBe(false);
    expect(inviteEmailEnabled({ RESEND_API_KEY: "k" } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(await sendInviteEmail(input, f as never, {} as NodeJS.ProcessEnv)).toBe("disabled");
    expect(f).not.toHaveBeenCalled();
  });
  it("sends the Spanish subject with the link, escaping the organization name", async () => {
    const f = vi.fn(async () => ({ ok: true }));
    expect(await sendInviteEmail(input, f as never, env)).toBe("sent");
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.subject).toBe("Te invitaron a un nuevo espacio en samehere");
    expect(body.to).toEqual(["a@b.co"]);
    expect(body.html).toContain("https://x/invite/T");
    expect(body.html).not.toContain("<b>");
  });
  it("a provider error or a network failure is reported, never thrown", async () => {
    expect(await sendInviteEmail(input, (async () => ({ ok: false })) as never, env)).toBe("failed");
    expect(await sendInviteEmail(input, (async () => { throw new Error("x"); }) as never, env)).toBe("failed");
  });
});
