import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";

describe("brand", () => {
  it("tiene nombre", () => expect(BRAND.name).toBe("Common"));
});
