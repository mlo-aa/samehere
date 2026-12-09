import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The tab and home-screen icons are the official isotype (lime + ocean) and nothing else.
describe("app icons", () => {
  it("icon.svg is the isotype with the two brand colors and no background", () => {
    const svg = readFileSync("src/app/icon.svg", "utf8");
    expect(svg).toContain("#CBEA4E");
    expect(svg).toContain("#1257A6");
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).not.toMatch(/<rect|<circle/);
  });
  it("favicon.ico holds 16 and 32 px images", () => {
    const ico = readFileSync("src/app/favicon.ico");
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)]).toEqual([0, 1, 2]);
    expect([ico[6], ico[22]]).toEqual([16, 32]);
  });
  it("apple-icon.png is 180x180", () => {
    const png = readFileSync("src/app/apple-icon.png");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([180, 180]);
  });
});
