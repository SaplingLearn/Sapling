// @vitest-environment jsdom
/**
 * Settings → Data → Developer (local only): the card exists only where
 * GET /api/auth/local-seed/sources answers; it picks a source, confirms in
 * words (no type-to-confirm), POSTs, follows GET every 2 s with the stages,
 * ends in the result by area and re-reads the profile; a failure shows the
 * backend's sentence with Try again.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const refreshProfile = vi.fn(async () => {});
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ refreshProfile }) }));

const api = vi.hoisted(() => ({
  getLocalSeedSources: vi.fn(),
  getLocalSeedStatus: vi.fn(),
  startLocalSeed: vi.fn(),
}));
vi.mock("@/lib/api", () => api);

import { DeveloperReseedCard } from "./DeveloperReseedCard";

const SOURCES = [
  { key: "cs", kind: "major", label: "Computer Science", blurb: "CS.", courses: [{ code: "CAS CS 111", name: "Intro" }], contents: { concepts: 12 } },
  { key: "local_demo", kind: "demo", label: "Sapling demo", blurb: "The demo.", courses: [], contents: { flashcards: 50 }, local_only: true },
];

const notFound = () => Object.assign(new Error('{"detail":"Not Found"}'), { status: 404, body: { detail: "Not Found" } });

beforeEach(() => {
  api.getLocalSeedSources.mockResolvedValue({ sources: SOURCES });
  api.getLocalSeedStatus.mockResolvedValue({ state: "ready" });
  api.startLocalSeed.mockResolvedValue({ state: "seeding", source: "local_demo" });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("DeveloperReseedCard", () => {
  it("is not there off a local backend", async () => {
    api.getLocalSeedSources.mockRejectedValue(notFound());
    const { container } = render(<DeveloperReseedCard />);
    await waitFor(() => expect(api.getLocalSeedSources).toHaveBeenCalled());
    await act(async () => {});
    expect(container.innerHTML).toBe("");
  });

  it("offers the sources, the demo chosen first", async () => {
    render(<DeveloperReseedCard />);
    expect(await screen.findByTestId("settings-developer")).toBeTruthy();
    expect(screen.getByRole("radiogroup", { name: "Sample data" })).toBeTruthy();
    expect(screen.getByTestId("settings-reseed-source-local_demo").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("settings-reseed-start").textContent).toBe("Reseed with Sapling demo…");
  });

  it("confirms in words, runs, follows the stages and shows the result, then re-reads the profile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<DeveloperReseedCard />);
    fireEvent.click(await screen.findByTestId("settings-reseed-source-cs"));
    fireEvent.click(screen.getByTestId("settings-reseed-start"));
    expect(screen.getByTestId("settings-reseed-confirm-step").textContent).toContain(
      "This replaces your study data with Computer Science: 1 course, 12 concepts.",
    );
    expect(api.startLocalSeed).not.toHaveBeenCalled();

    api.getLocalSeedStatus
      .mockResolvedValueOnce({ state: "seeding", stage: "courses", source: "cs" })
      .mockResolvedValueOnce({ state: "ready", result: { source: "cs", wiped: { notes: 2 }, created: { enrollments: 4, notes: 9 } } });
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-confirm")); });
    expect(api.startLocalSeed).toHaveBeenCalledWith("cs");
    await waitFor(() =>
      expect(screen.getByTestId("settings-reseed-progress-status").textContent).toBe("Step 3 of 6: Enrolling in courses"),
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect((await screen.findByTestId("settings-reseed-added-total")).textContent).toBe("Added 13 items");
    expect(screen.getByTestId("settings-reseed-replaced").textContent).toBe("Replaced 2 items: 2 notes");
    expect(refreshProfile).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("settings-reseed-done"));
    expect(screen.getByTestId("settings-reseed-start")).toBeTruthy();
  });

  it("cancels from the confirm step without running", async () => {
    render(<DeveloperReseedCard />);
    fireEvent.click(await screen.findByTestId("settings-reseed-start"));
    fireEvent.click(screen.getByTestId("settings-reseed-cancel"));
    expect(screen.getByTestId("settings-reseed-start")).toBeTruthy();
    expect(api.startLocalSeed).not.toHaveBeenCalled();
  });

  it("shows a failed run with its details and tries again", async () => {
    render(<DeveloperReseedCard />);
    fireEvent.click(await screen.findByTestId("settings-reseed-start"));
    api.getLocalSeedStatus.mockResolvedValueOnce({ state: "failed", error: "Seeding stopped.", error_detail: "KeyError: 'x'" });
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-confirm")); });
    const err = await screen.findByTestId("settings-reseed-error");
    expect(err.getAttribute("role")).toBe("alert");
    expect(err.textContent).toContain("Seeding stopped.");
    fireEvent.click(screen.getByTestId("settings-reseed-error-details-toggle"));
    expect(screen.getByTestId("settings-reseed-error-details").textContent).toBe("KeyError: 'x'");
    api.getLocalSeedStatus.mockResolvedValueOnce({ state: "seeding", stage: "prepare" });
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-retry")); });
    expect(api.startLocalSeed).toHaveBeenCalledTimes(2);
    expect(await screen.findByTestId("settings-reseed-progress")).toBeTruthy();
  });

  it("follows a run that is already going instead of starting another (409)", async () => {
    api.startLocalSeed.mockRejectedValue(Object.assign(new Error("busy"), { status: 409, body: { detail: "busy" } }));
    render(<DeveloperReseedCard />);
    fireEvent.click(await screen.findByTestId("settings-reseed-start"));
    api.getLocalSeedStatus.mockResolvedValue({ state: "seeding", stage: "study", source: "cs" });
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-confirm")); });
    await waitFor(() => expect(screen.getByTestId("settings-reseed-progress-status").textContent).toContain("Step 5 of 6"));
    expect(screen.getByTestId("settings-reseed-progress").textContent).toContain("Reseeding with Computer Science");
  });

  it("says the account is busy, not reseeded, when the 409 was another operation", async () => {
    api.startLocalSeed.mockRejectedValue(Object.assign(new Error("busy"), { status: 409, body: { detail: "busy" } }));
    render(<DeveloperReseedCard />);
    fireEvent.click(await screen.findByTestId("settings-reseed-start"));
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-confirm")); });
    const err = await screen.findByTestId("settings-reseed-error");
    expect(err.textContent).toContain("Another account operation is running");
    expect(screen.queryByTestId("settings-reseed-result")).toBeNull();
    expect(screen.getByTestId("settings-reseed-retry")).toBeTruthy();
  });

  it("names and retries the run it followed, not the source picked by default", async () => {
    api.getLocalSeedStatus
      .mockResolvedValueOnce({ state: "seeding", stage: "coursework", source: "cs" })
      .mockResolvedValueOnce({ state: "failed", error: "Seeding stopped.", source: "cs" });
    render(<DeveloperReseedCard />);
    await screen.findByTestId("settings-reseed-error");
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-retry")); });
    expect(api.startLocalSeed).toHaveBeenCalledWith("cs");
  });

  it("hands focus on when a step replaces the control that opened it", async () => {
    render(<DeveloperReseedCard />);
    fireEvent.click(await screen.findByTestId("settings-reseed-start"));
    expect(document.activeElement).toBe(screen.getByTestId("settings-reseed-confirm-text"));
    fireEvent.click(screen.getByTestId("settings-reseed-cancel"));
    expect(document.activeElement).toBe(screen.getByTestId("settings-reseed-start"));
    fireEvent.click(screen.getByTestId("settings-reseed-start"));
    api.getLocalSeedStatus.mockResolvedValue({ state: "seeding", stage: "prepare" });
    await act(async () => { fireEvent.click(screen.getByTestId("settings-reseed-confirm")); });
    expect(document.activeElement?.textContent).toBe("Reseeding with Sapling demo");
  });

  it("picks up a run already going when it opens", async () => {
    api.getLocalSeedStatus.mockResolvedValue({ state: "seeding", stage: "coursework" });
    render(<DeveloperReseedCard />);
    await waitFor(() => expect(screen.getByTestId("settings-reseed-progress-status").textContent).toContain("Step 4 of 6"));
  });
});
