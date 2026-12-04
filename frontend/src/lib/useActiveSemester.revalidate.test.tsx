// @vitest-environment jsdom
/**
 * useActiveSemester after a term rollover: a term stored while it was running
 * goes back to "All semesters" once it has ended; a past term picked on
 * purpose stays. The term list is one shared request, never one per consumer.
 *
 * Term dates sit far in the past / future so the real clock never matters.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor, cleanup } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ getSemesters: vi.fn() }));

import { getSemesters, type SemestersResponse } from "@/lib/api";
import { resetSemestersCache } from "@/lib/semesters";
import {
  ACTIVE_SEMESTER_EPOCH_PENDING,
  ACTIVE_SEMESTER_EPOCH_STORAGE_KEY,
  ACTIVE_SEMESTER_STORAGE_KEY,
  useActiveSemester,
} from "./useActiveSemester";

const mockedGetSemesters = vi.mocked(getSemesters);

const ENDED = { id: "t-old", term: "Fall", year: 2019, label: "Fall 2019", start_date: "2019-08-26", end_date: "2020-01-05", sort_key: 20193 };
const RUNNING = { id: "t-now", term: "Spring", year: 2020, label: "Spring 2020", start_date: "2020-01-13", end_date: "2099-05-17", sort_key: 20201 };
const TERMS: SemestersResponse = {
  semesters: [RUNNING, ENDED],
  current_term_id: "t-now",
  enroll_term_id: "t-now",
};

const label = () => window.localStorage.getItem(ACTIVE_SEMESTER_STORAGE_KEY);
const epoch = () => window.localStorage.getItem(ACTIVE_SEMESTER_EPOCH_STORAGE_KEY);
/** Let the term list's promise chain settle. */
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

beforeEach(() => {
  window.localStorage.clear();
  resetSemestersCache();
  mockedGetSemesters.mockReset();
  mockedGetSemesters.mockResolvedValue(TERMS);
});

afterEach(() => cleanup());

describe("useActiveSemester revalidation", () => {
  it("resets a legacy plain value whose term has ended", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2019");
    const { result } = renderHook(() => useActiveSemester());
    // Rendering is not held for the term list: the stored value shows first.
    expect(result.current[0]).toBe("Fall 2019");
    expect(result.current[2]).toBe(true);

    await waitFor(() => expect(result.current[0]).toBe(""));
    expect(label()).toBe("");
    expect(epoch()).toBeNull();
  });

  it("resets a term stored in an earlier epoch, in every consumer on the page", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2019");
    window.localStorage.setItem(ACTIVE_SEMESTER_EPOCH_STORAGE_KEY, "t-old");
    const a = renderHook(() => useActiveSemester());
    const b = renderHook(() => useActiveSemester());

    await waitFor(() => expect(a.result.current[0]).toBe(""));
    expect(b.result.current[0]).toBe("");
    expect(mockedGetSemesters).toHaveBeenCalledTimes(1);
  });

  it("keeps a past term picked after the rollover, across a reload", async () => {
    const first = renderHook(() => useActiveSemester());
    await settle();
    // Nothing stored: no request at all.
    expect(mockedGetSemesters).not.toHaveBeenCalled();

    act(() => first.result.current[1]("Fall 2019"));
    await settle();
    expect(label()).toBe("Fall 2019");
    expect(epoch()).toBe("t-now");

    // A reload: new consumers, a fresh term list.
    first.unmount();
    resetSemestersCache();
    const second = renderHook(() => useActiveSemester());
    await settle();
    expect(second.result.current[0]).toBe("Fall 2019");
    expect(label()).toBe("Fall 2019");
  });

  it("stamps the epoch at once when the term list is already loaded", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Spring 2020");
    const { result } = renderHook(() => useActiveSemester());
    await settle();
    expect(result.current[0]).toBe("Spring 2020");

    act(() => result.current[1]("Fall 2019"));
    expect(epoch()).toBe("t-now");
    expect(mockedGetSemesters).toHaveBeenCalledTimes(1);
  });

  it("a choice made while the term list is unreachable is kept, and stamped later", async () => {
    mockedGetSemesters.mockRejectedValue(new Error("offline"));
    const first = renderHook(() => useActiveSemester());
    act(() => first.result.current[1]("Fall 2019"));
    await settle();
    expect(label()).toBe("Fall 2019");
    expect(epoch()).toBe(ACTIVE_SEMESTER_EPOCH_PENDING);

    first.unmount();
    mockedGetSemesters.mockResolvedValue(TERMS);
    const second = renderHook(() => useActiveSemester());
    await waitFor(() => expect(epoch()).toBe("t-now"));
    expect(second.result.current[0]).toBe("Fall 2019");
  });

  it("keeps a running term, and keeps everything when the term list fails", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Spring 2020");
    const running = renderHook(() => useActiveSemester());
    await settle();
    expect(running.result.current[0]).toBe("Spring 2020");
    running.unmount();

    resetSemestersCache();
    mockedGetSemesters.mockRejectedValue(new Error("500"));
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2019");
    const failed = renderHook(() => useActiveSemester());
    await settle();
    expect(failed.result.current[0]).toBe("Fall 2019");
    expect(label()).toBe("Fall 2019");
  });

  it("clearing to All semesters drops the epoch", async () => {
    const { result } = renderHook(() => useActiveSemester());
    act(() => result.current[1]("Spring 2020"));
    await settle();
    act(() => result.current[1](""));
    expect(label()).toBe("");
    expect(epoch()).toBeNull();
  });

  it("still follows another tab's change (storage event)", async () => {
    const { result } = renderHook(() => useActiveSemester());
    await settle();
    act(() => {
      window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Spring 2020");
      window.dispatchEvent(new StorageEvent("storage", { key: ACTIVE_SEMESTER_STORAGE_KEY }));
    });
    expect(result.current[0]).toBe("Spring 2020");
  });
});
