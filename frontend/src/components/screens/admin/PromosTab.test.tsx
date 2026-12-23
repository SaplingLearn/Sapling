// @vitest-environment jsdom
/**
 * Admin → Promos: the card list (spots used, claims, on/off), the "set up
 * /card" banner when the printed link has no card, creating a card (the
 * launch one and a random-code one, whose link is shown once), editing,
 * the on/off switch, and the claims dialog.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

const api = vi.hoisted(() => ({
  adminPromoCards: vi.fn(),
  adminCreatePromoCard: vi.fn(),
  adminUpdatePromoCard: vi.fn(),
  adminPromoClaims: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

import { PromosTab } from "./PromosTab";
import { expiryDate, expiryIso } from "./PromoCardDialog";

const TIERS = [
  { slug: "free", name: "Free" }, { slug: "plus", name: "Plus" }, { slug: "pro", name: "Pro" },
];

const LAUNCH = {
  id: "c-launch", label: "Printed launch cards", tier: "pro", tier_name: "Pro", premium_slots: 100,
  premium_claimed: 37, premium_left: 63, claims: 41, active: true, expired: false, live: true,
  expires_at: null, created_at: "2026-12-11T00:00:00+00:00", is_launch: true,
};

const list = (cards: unknown[]) => ({ cards, tiers: TIERS, launch_code: "launch-card" });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
});
afterEach(cleanup);

describe("PromosTab", () => {
  it("lists cards with spots used and claims", async () => {
    api.adminPromoCards.mockResolvedValue(list([LAUNCH]));
    render(<PromosTab />);
    const row = await screen.findByTestId("admin-promo-row-c-launch");
    expect(within(row).getByTestId("admin-promo-spots-c-launch").textContent).toBe("37 / 100");
    expect(row.textContent).toContain("41");
    expect(row.textContent).toContain("/card");
    expect(screen.queryByTestId("admin-promo-no-launch")).toBeNull();
  });

  it("with no card on /card, offers to set it up and creates the launch card", async () => {
    api.adminPromoCards.mockResolvedValue(list([]));
    api.adminCreatePromoCard.mockResolvedValue({ card: LAUNCH, code: "launch-card" });
    render(<PromosTab />);
    fireEvent.click(await screen.findByTestId("admin-promo-new-launch"));
    expect((screen.getByTestId("admin-promo-label") as HTMLInputElement).value).toBe("Printed launch cards");
    fireEvent.click(screen.getByTestId("admin-promo-save"));
    await screen.findByTestId("admin-promo-created");
    expect(api.adminCreatePromoCard).toHaveBeenCalledWith({
      label: "Printed launch cards", tier: "pro", premium_slots: 100, expires_at: null, code: "launch-card",
    });
    expect((screen.getByTestId("admin-promo-created-url") as HTMLInputElement).value).toMatch(/\/card$/);
    expect(screen.queryByTestId("admin-promo-code-once")).toBeNull();
    expect(api.adminPromoCards).toHaveBeenCalledTimes(2); // reloaded
  });

  it("a random-code card shows its own link once", async () => {
    api.adminPromoCards.mockResolvedValue(list([LAUNCH]));
    api.adminCreatePromoCard.mockResolvedValue({ card: { ...LAUNCH, id: "c2", is_launch: false }, code: "AbCdEfGh1234" });
    render(<PromosTab />);
    fireEvent.click(await screen.findByTestId("admin-promo-new"));
    fireEvent.change(screen.getByTestId("admin-promo-label"), { target: { value: "Career fair" } });
    fireEvent.change(screen.getByTestId("admin-promo-slots"), { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("admin-promo-save"));
    await screen.findByTestId("admin-promo-code-once");
    expect(api.adminCreatePromoCard.mock.calls[0][0]).toEqual({
      label: "Career fair", tier: "pro", premium_slots: 25, expires_at: null,
    });
    expect((screen.getByTestId("admin-promo-created-url") as HTMLInputElement).value).toMatch(/\/card\?c=AbCdEfGh1234$/);
  });

  it("the switch turns a card off", async () => {
    api.adminPromoCards.mockResolvedValue(list([LAUNCH]));
    api.adminUpdatePromoCard.mockResolvedValue({ card: { ...LAUNCH, active: false } });
    render(<PromosTab />);
    fireEvent.click(await screen.findByTestId("admin-promo-toggle-c-launch"));
    await waitFor(() => expect(api.adminUpdatePromoCard).toHaveBeenCalledWith("c-launch", { active: false }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Printed launch cards is off"));
  });

  it("edit sends only what changed and refuses spots below what is claimed", async () => {
    api.adminPromoCards.mockResolvedValue(list([LAUNCH]));
    api.adminUpdatePromoCard.mockResolvedValue({ card: LAUNCH });
    render(<PromosTab />);
    fireEvent.click(await screen.findByTestId("admin-promo-edit-c-launch"));
    fireEvent.change(screen.getByTestId("admin-promo-slots"), { target: { value: "30" } });
    expect((screen.getByTestId("admin-promo-save") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByTestId("admin-promo-slots"), { target: { value: "150" } });
    fireEvent.change(screen.getByTestId("admin-promo-expires"), { target: { value: "2026-12-31" } });
    fireEvent.click(screen.getByTestId("admin-promo-save"));
    await waitFor(() => expect(api.adminUpdatePromoCard).toHaveBeenCalledWith("c-launch", {
      premium_slots: 150, expires_at: expiryIso("2026-12-31"),
    }));
  });

  it("claims dialog lists who claimed, the tier each got, and fresh counts", async () => {
    api.adminPromoCards.mockResolvedValue(list([LAUNCH]));
    api.adminPromoClaims.mockResolvedValue({
      // The card has had more claims since the list loaded, and is now Plus.
      card: { ...LAUNCH, claims: 42, premium_claimed: 38, tier: "plus", tier_name: "Plus" }, truncated: false,
      claims: [
        { user_id: "u1", name: "Ada", email: "ada@bu.edu", premium: true, tier: "pro", tier_name: "Pro",
          claimed_at: new Date().toISOString() },
        { user_id: "u2", name: null, email: "late@bu.edu", premium: false, tier: null, tier_name: null,
          claimed_at: new Date().toISOString() },
      ],
    });
    render(<PromosTab />);
    fireEvent.click(await screen.findByTestId("admin-promo-claims-c-launch"));
    const table = await screen.findByTestId("admin-promo-claims-table");
    expect(table.textContent).toContain("Ada");
    expect(table.textContent).toContain("Pro"); // what Ada got, not the card's tier now
    expect(table.textContent).not.toContain("Plus");
    expect(table.textContent).toContain("late@bu.edu");
    expect(screen.getByTestId("admin-promo-claims").textContent).toContain("42 accounts claimed this card; 38 got premium.");
    expect(api.adminPromoClaims).toHaveBeenCalledWith("c-launch");
  });

  it("the switch shows the saved state even when the list reload fails", async () => {
    api.adminPromoCards.mockResolvedValueOnce(list([LAUNCH])).mockRejectedValue(new Error("reload down"));
    api.adminUpdatePromoCard.mockResolvedValue({ card: { ...LAUNCH, active: false, live: false } });
    render(<PromosTab />);
    const toggle = await screen.findByTestId("admin-promo-toggle-c-launch");
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(screen.getByTestId("admin-promo-toggle-c-launch").getAttribute("aria-checked")).toBe("false"));
  });

  it("the spots meter reads as spots, not a daily limit", async () => {
    api.adminPromoCards.mockResolvedValue(list([LAUNCH]));
    render(<PromosTab />);
    const row = await screen.findByTestId("admin-promo-row-c-launch");
    expect(within(row).getByRole("meter").getAttribute("aria-valuetext")).toBe("37 of 100 premium spots claimed");
  });

  it("a failed first load offers a retry", async () => {
    api.adminPromoCards.mockRejectedValue(new Error("boom"));
    render(<PromosTab />);
    expect(await screen.findByTestId("admin-promos-retry")).toBeTruthy();
  });
});

describe("expiry dates", () => {
  it("round-trips a local date through the end of that day", () => {
    expect(expiryIso("")).toBeNull();
    expect(expiryDate(expiryIso("2026-12-31"))).toBe("2026-12-31");
    expect(expiryDate(null)).toBe("");
  });
});
