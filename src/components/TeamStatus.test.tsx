// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { translator } from "@/i18n";
import TeamStatus from "./TeamStatus";

afterEach(cleanup);
const declared = { threshold: 2, members: 3 };
const show = (props: Partial<React.ComponentProps<typeof TeamStatus>>, locale: "en" | "es" = "en") =>
  render(<TeamStatus t={translator(locale)} orgId="o1" isAdmin declared={declared} chain={{ members: 1, threshold: 1 }} {...props} />);

describe("TeamStatus after creating the community", () => {
  it("an admin sees what to do, the 1/3 progress and one button that goes to the email invitations", () => {
    show({});
    expect(screen.getByRole("heading", { name: "Invite 2 admins to turn on payments" })).toBeTruthy();
    expect(screen.getByTestId("progress-label").textContent).toBe("1/3");
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("1");
    expect(bar.getAttribute("aria-valuemax")).toBe("3");
    expect(screen.getByRole("link", { name: "Invite by email" }).getAttribute("href")).toBe("/orgs/o1/invite#admins");
  });
  it("counts down as admins join, and speaks Spanish with voseo", () => {
    show({ chain: { members: 2, threshold: 1 } }, "es");
    expect(screen.getByRole("heading", { name: "Invitá a 1 admin para activar los pagos" })).toBeTruthy();
    expect(screen.getByTestId("progress-label").textContent).toBe("2/3");
    expect(screen.getByRole("link", { name: "Invitar por correo" })).toBeTruthy();
  });
  it("a non-admin gets the plain status without an invite button, and a complete team shows nothing", () => {
    show({ isAdmin: false });
    expect(screen.queryByRole("link", { name: "Invite by email" })).toBeNull();
    expect(screen.getByText(/Payments are off until the team is complete/)).toBeTruthy();
    cleanup();
    const { container } = show({ chain: { members: 3, threshold: 2 } });
    expect(container.textContent).toBe("");
  });
  it("suggests an optional logo and description after creating, linking to the settings, and only while the profile is empty", () => {
    show({ profileMissing: true });
    const link = screen.getByRole("link", { name: "Add a logo and description" });
    expect(link.getAttribute("href")).toBe("/orgs/o1/settings");
    expect(screen.getByText("Optional")).toBeTruthy();
    cleanup();
    show({ profileMissing: false });
    expect(screen.queryByRole("link", { name: "Add a logo and description" })).toBeNull();
    cleanup();
    show({ profileMissing: true }, "es");
    expect(screen.getByRole("link", { name: "Agregá logo y descripción" })).toBeTruthy();
  });
});
