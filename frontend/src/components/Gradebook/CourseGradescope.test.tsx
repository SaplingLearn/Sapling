// @vitest-environment jsdom
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getGradescopeStatus, listGradescopeLinks, syncGradescopeCourse } from "@/lib/api/gradescope";
import { CourseGradescope } from "./CourseGradescope";

vi.mock("@/lib/api/gradescope", () => ({
  getGradescopeStatus: vi.fn(),
  listGradescopeLinks: vi.fn(),
  syncGradescopeCourse: vi.fn(),
}));

const props = { userId: "u1", courseId: "cs1", semester: "Fall 2026" };
const lastSync = "2026-10-01T12:00:00.000Z";
const enrollmentLink = {
  id: "l1", sapling_course_id: "cs1", gradescope_course_id: "123", last_synced_at: lastSync,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(lastSync));
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.mocked(getGradescopeStatus).mockResolvedValue({
    state: "connected", has_credentials: true, auth_mode: "cookies", last_synced_at: lastSync,
  });
  vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [enrollmentLink] });
  vi.mocked(syncGradescopeCourse).mockResolvedValue({ inserted: 1, updated: 0, skipped: 0, failed: 0 });
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("course Gradescope sync", () => {
  it("syncs a linked course and term again when due after opt-in, then stops when disabled", async () => {
    const onSynced = vi.fn();
    await act(async () => { render(<CourseGradescope {...props} onSynced={onSynced} />); });
    expect(listGradescopeLinks).toHaveBeenCalledWith("u1", "Fall 2026");
    const toggle = screen.getByRole("switch");
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await act(async () => { await vi.advanceTimersByTimeAsync(14 * 60_000); });
    expect(syncGradescopeCourse).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(syncGradescopeCourse).toHaveBeenCalledExactlyOnceWith("u1", "cs1", "Fall 2026");
    expect(onSynced).toHaveBeenCalledOnce();
    fireEvent.click(toggle);
    await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
    expect(syncGradescopeCourse).toHaveBeenCalledOnce();
  });

  it("directs an unmatched course to Settings without offering a sync", async () => {
    vi.mocked(listGradescopeLinks).mockResolvedValue({ links: [] });
    await act(async () => { render(<CourseGradescope {...props} onSynced={vi.fn()} />); });
    expect(screen.getByRole("link", { name: "Gradescope settings" })).toHaveAttribute("href", "/settings/connections");
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });
});
