import { describe, expect, it } from "vitest";
import { hashInviteToken, inviteLinkUrl, inviteMessage, isInviteToken, maskEmail, newInviteToken, whatsappShareUrl } from "./inviteLink";

describe("invite links", () => {
  it("tokens are unique, well formed, and only their hash is derivable", () => {
    const a = newInviteToken(), b = newInviteToken();
    expect(a).not.toBe(b);
    expect(isInviteToken(a)).toBe(true);
    expect(isInviteToken("short")).toBe(false);
    expect(isInviteToken(`${a.slice(0, 42)}!`)).toBe(false);
    expect(hashInviteToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteToken(a)).not.toContain(a);
  });
  it("builds the link without double slashes", () => {
    expect(inviteLinkUrl("https://x.app/", "T")).toBe("https://x.app/invite/T");
  });
  it("the message is in the requested language and the WhatsApp link encodes it", () => {
    expect(inviteMessage("es", "Casa Común", "https://x/invite/T")).toBe("Te invitaron a Casa Común en samehere: https://x/invite/T");
    expect(inviteMessage("en", "Casa", "L")).toBe("You were invited to Casa on samehere: L");
    const u = new URL(whatsappShareUrl("es", "Casa & Co", "https://x/invite/T"));
    expect(u.origin + u.pathname).toBe("https://wa.me/");
    expect(u.searchParams.get("text")).toBe("Te invitaron a Casa & Co en samehere: https://x/invite/T");
  });
  it("masks the mailbox", () => { expect(maskEmail("ana@gmail.com")).toBe("a***@gmail.com"); });
});
