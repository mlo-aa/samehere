// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/i18n/client";
import Tour, { TourButton, resetTourSession } from "./Tour";

const mount = () => render(<I18nProvider locale="en"><main><TourButton className="opener" /><Tour /></main></I18nProvider>);

beforeEach(() => { window.localStorage.clear(); resetTourSession(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Tour", () => {
  it("opens on first use, focuses the step title, and announces steps politely", () => {
    mount();
    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBeNull(); // it does not block the page
    const title = screen.getByRole("heading", { level: 2 });
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(title.parentElement?.getAttribute("aria-live")).toBe("polite");
    fireEvent.click(screen.getByText("Next"));
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
  });

  it("closes even when localStorage throws (Skip tour hides it until a reload)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    mount();
    fireEvent.click(screen.getByText("Skip tour"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes with Escape and returns focus to <main> after the first-run tour", () => {
    mount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.tagName).toBe("MAIN");
  });

  it("when reopened from the button, focus goes to the title and back to that button on close", () => {
    window.localStorage.setItem("samehere.tour.v1", "done");
    mount();
    expect(screen.queryByRole("dialog")).toBeNull();
    const opener = document.querySelector<HTMLButtonElement>(".opener")!;
    opener.focus();
    act(() => { fireEvent.click(opener); });
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
