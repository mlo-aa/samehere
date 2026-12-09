import { describe, expect, it } from "vitest";
import { walletLabels } from "./teamLabels";

describe("walletLabels", () => {
  it("names a wallet by the member's display name, by the wallet linked to their account, or by the invitation's email", () => {
    const labels = walletLabels({
      members: [{ display_name: "Ana", wallet: "GA", user_id: "u1" }, { display_name: "Beto", wallet: null, user_id: "u2" }],
      userWallets: [{ user_id: "u2", wallet: "GB" }],
      invites: [{ wallet: "GC", email: "carla@example.com" }, { wallet: "GA", email: "ana@example.com" }, { wallet: null, email: "x@example.com" }],
    });
    expect(labels.get("GA")).toBe("Ana"); // the display name beats the email
    expect(labels.get("GB")).toBe("Beto");
    expect(labels.get("GC")).toBe("carla@example.com"); // a new admin after a rotation: labelled with the invitation's email
    expect(labels.size).toBe(3);
  });
});
