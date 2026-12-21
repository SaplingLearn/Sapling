// @vitest-environment jsdom
/** /connect/claude (Trov #168): the consent card and its expired, signed-out and error states. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@/lib/apiError";

const params = vi.hoisted(() => ({ value: new URLSearchParams("request=req1") }));
const startReauth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reauth", () => ({ startReauth }));
const signOut = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useSearchParams: () => params.value }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ signOut }) }));
vi.mock("@/lib/mcpApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mcpApi")>()),
  getConsentRequest: vi.fn(),
  decideConsentRequest: vi.fn(),
}));

import { ClaudeConsent } from "./ClaudeConsent";

const REQ = { client_name: "Claude", user_display_name: "Andres Lopez", redirect_host: "claude.ai" };
import { decideConsentRequest, getConsentRequest } from "@/lib/mcpApi";

const assign = vi.fn();

beforeEach(() => {
  params.value = new URLSearchParams("request=req1");
  vi.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("ClaudeConsent", () => {
  it("shows one card: who is signed in, what Claude can do and can't, one Allow and Cancel", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    render(<ClaudeConsent />);
    expect(await screen.findByTestId("mcp-consent-title")).toHaveTextContent("Allow Claude to use your Sapling account?");
    expect(getConsentRequest).toHaveBeenCalledWith("req1");
    expect(screen.getByTestId("mcp-consent-account")).toHaveTextContent("Signed in as Andres Lopez");
    expect(screen.getByText("See your courses and progress")).toBeInTheDocument();
    expect(screen.getByText("Add notes, files and deadlines")).toBeInTheDocument();
    expect(screen.getByText("Send bug reports for you")).toBeInTheDocument();
    expect(screen.getByText("Claude can't answer quizzes or flashcards for you, change grades or delete anything.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Allow" })).toHaveLength(1);
    expect(screen.queryByRole("switch")).toBeNull(); // no toggles at sign-in
    expect(screen.getByText("You can change this or disconnect anytime in Settings.")).toBeInTheDocument();
    expect(screen.getByTestId("mcp-consent-redirect-host")).toHaveTextContent("You'll go back to claude.ai.");
  });

  it("Allow posts the decision and follows redirect_to back to Claude", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    vi.mocked(decideConsentRequest).mockResolvedValue({ redirect_to: "https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz" });
    render(<ClaudeConsent />);
    fireEvent.click(await screen.findByTestId("mcp-consent-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz"));
    expect(decideConsentRequest).toHaveBeenCalledWith("req1", true);
    expect(screen.getByTestId("mcp-consent-allow")).toBeDisabled();
  });

  it("Cancel posts a refusal and follows its redirect_to", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    vi.mocked(decideConsentRequest).mockResolvedValue({ redirect_to: "https://claude.ai/api/mcp/auth_callback?error=access_denied" });
    render(<ClaudeConsent />);
    fireEvent.click(await screen.findByTestId("mcp-consent-cancel"));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(decideConsentRequest).toHaveBeenCalledWith("req1", false);
  });

  it("refuses to follow a redirect that is not an http(s) URL", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    vi.mocked(decideConsentRequest).mockResolvedValue({ redirect_to: "javascript:alert(1)" });
    render(<ClaudeConsent />);
    fireEvent.click(await screen.findByTestId("mcp-consent-allow"));
    expect(await screen.findByTestId("mcp-consent-decide-error")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.getByTestId("mcp-consent-allow")).toBeEnabled();
  });

  it("an unknown or expired request says so and offers no Allow", async () => {
    vi.mocked(getConsentRequest).mockRejectedValue(new ApiError("gone", 404));
    render(<ClaudeConsent />);
    expect(await screen.findByTestId("mcp-consent-expired")).toHaveTextContent("This link has expired");
    expect(screen.queryByTestId("mcp-consent-allow")).toBeNull();
  });

  it("a page with no request id reads as expired without asking the server", async () => {
    params.value = new URLSearchParams("");
    render(<ClaudeConsent />);
    expect(await screen.findByTestId("mcp-consent-expired")).toBeInTheDocument();
    expect(getConsentRequest).not.toHaveBeenCalled();
  });

  it("signed out: Sign in goes through the normal sign-in and comes back to this page", async () => {
    vi.mocked(getConsentRequest).mockRejectedValue(new ApiError("no session", 401));
    render(<ClaudeConsent />);
    expect(await screen.findByTestId("mcp-consent-signed-out")).toHaveTextContent("Sign in to Sapling to continue");
    fireEvent.click(screen.getByTestId("mcp-consent-sign-in"));
    expect(startReauth).toHaveBeenCalledTimes(1);
  });

  it("too many decisions says to wait, and Allow can be tried again", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    vi.mocked(decideConsentRequest).mockRejectedValue(new ApiError("slow down", 429));
    render(<ClaudeConsent />);
    fireEvent.click(await screen.findByTestId("mcp-consent-allow"));
    expect(await screen.findByTestId("mcp-consent-decide-error")).toHaveTextContent("Too many tries. Wait a minute, then try again.");
    expect(screen.getByTestId("mcp-consent-allow")).toBeEnabled();
  });

  it("a request that expired while open turns to the expired copy on Allow", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    vi.mocked(decideConsentRequest).mockRejectedValue(new ApiError("expired", 410));
    render(<ClaudeConsent />);
    fireEvent.click(await screen.findByTestId("mcp-consent-allow"));
    expect(await screen.findByTestId("mcp-consent-expired")).toBeInTheDocument();
  });

  it("any other failure can be retried", async () => {
    vi.mocked(getConsentRequest)
      .mockRejectedValueOnce(new ApiError("down", 503))
      .mockResolvedValueOnce(REQ);
    render(<ClaudeConsent />);
    expect(await screen.findByTestId("mcp-consent-error")).toHaveTextContent("Couldn't load this request");
    fireEvent.click(screen.getByTestId("mcp-consent-retry"));
    expect(await screen.findByTestId("mcp-consent-title")).toBeInTheDocument();
  });

  it("Not you? signs out and asks to sign in", async () => {
    vi.mocked(getConsentRequest).mockResolvedValue(REQ);
    signOut.mockResolvedValue(undefined);
    render(<ClaudeConsent />);
    fireEvent.click(await screen.findByTestId("mcp-consent-not-you"));
    expect(await screen.findByTestId("mcp-consent-signed-out")).toBeInTheDocument();
    expect(signOut).toHaveBeenCalled();
  });
});
