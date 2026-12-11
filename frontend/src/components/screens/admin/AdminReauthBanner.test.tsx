// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const startReauth = vi.fn();
vi.mock("@/lib/reauth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/reauth")>();
  return { ...actual, startReauth: () => startReauth() };
});

const verifyWithPasskey = vi.fn();
const addPasskey = vi.fn();
vi.mock("@/lib/passkeys", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/passkeys")>();
  return { ...actual, verifyWithPasskey: () => verifyWithPasskey(), addPasskey: () => addPasskey() };
});

import { ApiError } from "@/lib/apiError";
import { PasskeyError } from "@/lib/passkeys";
import { notifyReauthRequired, onReauthResolved } from "@/lib/reauth";
import { AdminReauthBanner } from "./AdminReauthBanner";

afterEach(() => {
  cleanup();
  startReauth.mockReset();
  verifyWithPasskey.mockReset();
  addPasskey.mockReset();
});

const banner = () => screen.getByTestId("admin-reauth-banner");
const button = () => screen.getByTestId("admin-reauth-signin");

describe("AdminReauthBanner", () => {
  it("renders only the live region until an admin call needs a step-up", () => {
    render(<AdminReauthBanner />);
    expect(screen.getByTestId("admin-reauth-region")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-reauth-banner")).toBeNull();
  });

  it("offers to sign in again, and only goes when asked", () => {
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired());
    expect(banner()).toHaveTextContent(/sign in with Google again/i);
    expect(startReauth).not.toHaveBeenCalled();
    fireEvent.click(button());
    expect(startReauth).toHaveBeenCalledTimes(1);
  });

  it("says what happened and how recent the sign-in must be", () => {
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired({ code: "reauth_required", maxAgeSeconds: 259200 }));
    expect(banner()).toHaveTextContent(/admin sign-in has expired/i);
    expect(banner()).toHaveTextContent(/in the last 3 days/);
    // A destructive action's stricter window wins.
    act(() => notifyReauthRequired({ code: "reauth_required", maxAgeSeconds: 1800 }));
    expect(banner()).toHaveTextContent(/in the last 30 minutes/);
    act(() => notifyReauthRequired({ code: "reauth_required", maxAgeSeconds: 259200 }));
    expect(banner()).toHaveTextContent(/in the last 30 minutes/);
  });

  it("verifies with a passkey in place, then reports it resolved with a reload after a failed read", async () => {
    verifyWithPasskey.mockResolvedValue(undefined);
    const resolved = vi.fn();
    const off = onReauthResolved(resolved);
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired({ code: "passkey_required", maxAgeSeconds: 604800, method: "GET" }));
    expect(banner()).toHaveAttribute("data-code", "passkey_required");
    expect(banner()).toHaveTextContent(/in the last 7 days/);
    expect(button()).toHaveTextContent("Verify with passkey");
    fireEvent.click(button());
    await waitFor(() => expect(screen.queryByTestId("admin-reauth-banner")).toBeNull());
    expect(verifyWithPasskey).toHaveBeenCalledTimes(1);
    expect(startReauth).not.toHaveBeenCalled();
    expect(screen.getByTestId("admin-reauth-done")).toHaveTextContent(/verified/i);
    expect(resolved).toHaveBeenCalledWith(true);
    off();
  });

  it("does not ask for a reload when only an action failed", async () => {
    verifyWithPasskey.mockResolvedValue(undefined);
    const resolved = vi.fn();
    const off = onReauthResolved(resolved);
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired({ code: "passkey_required", maxAgeSeconds: 1800, method: "POST" }));
    fireEvent.click(button());
    await waitFor(() => expect(resolved).toHaveBeenCalledWith(false));
    off();
  });

  it("shows why a passkey check failed and keeps the prompt", async () => {
    verifyWithPasskey.mockRejectedValue(new PasskeyError("The passkey prompt was closed before it finished. Try again."));
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired({ code: "passkey_required", method: "GET" }));
    fireEvent.click(button());
    expect(await screen.findByTestId("admin-reauth-error")).toHaveTextContent(/prompt was closed/);
    expect(banner()).toBeInTheDocument();
    expect(button()).not.toBeDisabled();
  });

  it("sets up a first passkey in place", async () => {
    addPasskey.mockResolvedValue({ id: "pk", name: "Mac" });
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired({ code: "passkey_setup_required", method: "GET" }));
    expect(banner()).toHaveTextContent(/set up a passkey for admin/i);
    fireEvent.click(button());
    await waitFor(() => expect(screen.getByTestId("admin-reauth-done")).toHaveTextContent(/passkey added/i));
    expect(addPasskey).toHaveBeenCalledTimes(1);
  });

  it("goes to Google first when a first passkey needs a fresh sign-in", async () => {
    addPasskey.mockRejectedValue(new ApiError("{}", 401, { code: "reauth_required" }));
    render(<AdminReauthBanner />);
    act(() => notifyReauthRequired({ code: "passkey_setup_required", method: "GET" }));
    fireEvent.click(button());
    await waitFor(() => expect(startReauth).toHaveBeenCalledTimes(1));
  });
});
