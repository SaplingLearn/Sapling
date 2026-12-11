// @vitest-environment jsdom
/**
 * Admin → Passkeys: your own passkeys (add, remove) and every admin's status
 * (the rollout line, removing a lost device's passkeys).
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warn: vi.fn() }));
vi.mock("@/components/ToastProvider", () => ({ useToast: () => toast }));

const api = vi.hoisted(() => ({
  listMyPasskeys: vi.fn(),
  adminPasskeyOverview: vi.fn(),
  removeMyPasskey: vi.fn(),
  resetAdminPasskeys: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

const passkeys = vi.hoisted(() => ({ addPasskey: vi.fn() }));
vi.mock("@/lib/passkeys", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/passkeys")>();
  return { ...actual, addPasskey: () => passkeys.addPasskey() };
});

const startReauth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reauth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/reauth")>();
  return { ...actual, startReauth: () => startReauth() };
});

import { ApiError } from "@/lib/apiError";
import { PasskeyError } from "@/lib/passkeys";
import { PasskeysTab } from "./PasskeysTab";

const MAC = {
  id: "pk-mac", name: "Mac", created_at: "2026-12-01T00:00:00+00:00",
  last_used_at: null, backed_up: true,
};
const ADA = { user_id: "user_ada", email: "ada@example.edu", passkeys: 1, last_used_at: null };
const BOB = { user_id: "user_bob", email: "bob@example.edu", passkeys: 0, last_used_at: null };

function serve({ enforced = false, mine = [MAC], admins = [ADA, BOB] } = {}) {
  api.listMyPasskeys.mockResolvedValue({ passkeys: mine, enforced });
  api.adminPasskeyOverview.mockResolvedValue({ admins, enforced });
}

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
  passkeys.addPasskey.mockReset();
  startReauth.mockReset();
});
afterEach(cleanup);

describe("PasskeysTab", () => {
  it("lists your passkeys and every admin, and says who still needs one", async () => {
    serve();
    render(<PasskeysTab />);
    const mine = await screen.findByTestId("admin-passkeys-mine");
    expect(mine).toHaveTextContent("Mac");
    expect(mine).toHaveTextContent("Synced");
    const admins = screen.getByTestId("admin-passkeys-admins");
    expect(within(admins).getByText("ada@example.edu")).toBeInTheDocument();
    expect(within(admins).getByText("bob@example.edu")).toBeInTheDocument();
    expect(screen.getByTestId("admin-passkeys-status")).toHaveTextContent(/1 admin has no passkey/);
    // Only an admin with passkeys can have them removed.
    expect(screen.getByTestId("admin-passkeys-reset-user_ada")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-passkeys-reset-user_bob")).toBeNull();
  });

  it("says when passkeys are required", async () => {
    serve({ enforced: true, admins: [ADA] });
    render(<PasskeysTab />);
    expect(await screen.findByTestId("admin-passkeys-status")).toHaveTextContent(/are required/);
  });

  it("shows an empty state with no passkeys", async () => {
    serve({ mine: [] });
    render(<PasskeysTab />);
    expect(await screen.findByTestId("admin-passkeys-none")).toBeInTheDocument();
  });

  it("adds a passkey and reloads", async () => {
    serve();
    passkeys.addPasskey.mockResolvedValue({ ...MAC, id: "pk-2", name: "iPhone" });
    render(<PasskeysTab />);
    await screen.findByTestId("admin-passkeys-mine");
    fireEvent.click(screen.getByTestId("admin-passkeys-add"));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Passkey added: iPhone"));
    expect(api.listMyPasskeys).toHaveBeenCalledTimes(2);
  });

  it("goes to Google when a first passkey needs a fresh sign-in", async () => {
    serve({ mine: [] });
    passkeys.addPasskey.mockRejectedValue(new ApiError("{}", 401, { code: "reauth_required" }));
    render(<PasskeysTab />);
    await screen.findByTestId("admin-passkeys-none");
    fireEvent.click(screen.getByTestId("admin-passkeys-add"));
    await waitFor(() => expect(startReauth).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows a cancelled prompt as its own sentence", async () => {
    serve();
    passkeys.addPasskey.mockRejectedValue(new PasskeyError("The passkey prompt was closed before it finished. Try again."));
    render(<PasskeysTab />);
    await screen.findByTestId("admin-passkeys-mine");
    fireEvent.click(screen.getByTestId("admin-passkeys-add"));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(
      "The passkey prompt was closed before it finished. Try again.",
    ));
  });

  it("removes one of your passkeys", async () => {
    serve();
    api.removeMyPasskey.mockResolvedValue({ ok: true });
    render(<PasskeysTab />);
    fireEvent.click(await screen.findByTestId("admin-passkeys-remove-pk-mac"));
    await waitFor(() => expect(api.removeMyPasskey).toHaveBeenCalledWith("pk-mac"));
    expect(toast.success).toHaveBeenCalledWith("Passkey removed");
  });

  it("a remove that needs a passkey check says so, not the raw 401", async () => {
    serve();
    api.removeMyPasskey.mockRejectedValue(new ApiError('{"detail":{}}', 401, { code: "passkey_required" }));
    render(<PasskeysTab />);
    fireEvent.click(await screen.findByTestId("admin-passkeys-remove-pk-mac"));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(toast.error.mock.calls[0][0]).toMatch(/^Remove failed: .*"Verify with passkey"/);
  });

  it("removes another admin's passkeys after a confirm", async () => {
    serve();
    api.resetAdminPasskeys.mockResolvedValue({ removed: 1 });
    render(<PasskeysTab />);
    fireEvent.click(await screen.findByTestId("admin-passkeys-reset-user_ada"));
    expect(api.resetAdminPasskeys).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("admin-passkeys-reset-confirm"));
    await waitFor(() => expect(api.resetAdminPasskeys).toHaveBeenCalledWith("user_ada"));
    expect(toast.success).toHaveBeenCalledWith("Removed 1 passkey for ada@example.edu");
  });
});
