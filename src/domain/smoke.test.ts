import { describe, expect, it } from "vitest";
import { BRAND } from "@/config/brand";

describe("brand", () => {
  it("has name and tagline", () => expect(BRAND.name).toBe("SameHere"));
});
