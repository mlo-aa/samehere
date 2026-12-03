// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PointerFx from "./PointerFx";

const rect = { left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
let reduced = false;
beforeEach(() => {
  reduced = false;
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce") ? reduced : false, addEventListener: () => undefined, removeEventListener: () => undefined }));
  document.body.innerHTML = '<div class="glass-card fx-tilt" id="card"><span id="inner">x</span></div><button class="btn btn-primary" id="btn">Go</button>';
  for (const id of ["card", "btn"]) document.getElementById(id)!.getBoundingClientRect = () => rect;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const fire = (el: Element, type: string, init: PointerEventInit) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, ...init }));

describe("PointerFx: one delegated layer for pointer and touch", () => {
  it("a mouse over a card sets the glow position and the tilt, and leaving clears them", async () => {
    render(<PointerFx />);
    const card = document.getElementById("card")!;
    fire(document.getElementById("inner")!, "pointermove", { pointerType: "mouse", clientX: 150, clientY: 25 });
    await frame();
    expect(card.dataset.fx).toBe("on");
    expect(card.style.getPropertyValue("--mx")).toBe("75.0%");
    expect(card.style.getPropertyValue("--my")).toBe("25.0%");
    expect(parseFloat(card.style.getPropertyValue("--ty"))).toBeGreaterThan(0);   // right of centre tilts to the right
    expect(parseFloat(card.style.getPropertyValue("--tx"))).toBeGreaterThan(0);   // above centre tilts up
    fire(document.body, "pointermove", { pointerType: "mouse", clientX: 900, clientY: 900 });
    expect(card.dataset.fx).toBeUndefined();
  });
  it("a finger only counts while it is down: no hover effect for a finger that is not touching", async () => {
    render(<PointerFx />);
    const card = document.getElementById("card")!;
    fire(card, "pointermove", { pointerType: "touch", buttons: 0, clientX: 100, clientY: 50 });
    await frame();
    expect(card.dataset.fx).toBeUndefined();
    fire(card, "pointerdown", { pointerType: "touch", buttons: 1, clientX: 100, clientY: 50 });
    await frame();
    expect(card.dataset.fx).toBe("on");
    fire(card, "pointerup", { pointerType: "touch" });
    expect(card.dataset.fx).toBeUndefined();    // a finger leaves no hover behind
  });
  it("buttons get a press state on pointer down and lose it on up or cancel (also for touch)", () => {
    render(<PointerFx />);
    const btn = document.getElementById("btn")!;
    fire(btn, "pointerdown", { pointerType: "touch", buttons: 1 });
    expect(btn.dataset.pressed).toBe("true");
    fire(btn, "pointercancel", { pointerType: "touch" });
    expect(btn.dataset.pressed).toBeUndefined();
    fire(btn, "pointerdown", { pointerType: "mouse", buttons: 1 });
    fire(document.body, "pointerup", { pointerType: "mouse" });
    expect(btn.dataset.pressed).toBeUndefined();
  });
  it("with reduced motion there is no glow or tilt, only the press state", async () => {
    reduced = true;
    render(<PointerFx />);
    const card = document.getElementById("card")!, btn = document.getElementById("btn")!;
    fire(card, "pointermove", { pointerType: "mouse", clientX: 150, clientY: 25 });
    fire(btn, "pointerdown", { pointerType: "mouse", buttons: 1 });
    await frame();
    expect(card.dataset.fx).toBeUndefined();
    expect(btn.dataset.fx).toBeUndefined();
    expect(btn.dataset.pressed).toBe("true");
  });
  it("removes its listeners when it unmounts", async () => {
    const view = render(<PointerFx />);
    view.unmount();
    const card = document.getElementById("card")!;
    fire(card, "pointermove", { pointerType: "mouse", clientX: 150, clientY: 25 });
    await frame();
    expect(card.dataset.fx).toBeUndefined();
  });
});
