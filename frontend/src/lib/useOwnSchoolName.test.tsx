// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ fetchPublicProfile: vi.fn() }));

import { fetchPublicProfile } from "@/lib/api";
import { rememberOwnSchoolName, resetOwnSchoolNameCache, showCatalog, useOwnSchoolName } from "./useOwnSchoolName";

const mocked = vi.mocked(fetchPublicProfile);

afterEach(() => {
  resetOwnSchoolNameCache();
  mocked.mockReset();
});

describe("useOwnSchoolName", () => {
  it("is unknown until the profile answers, then the typed school (blank = none)", async () => {
    mocked.mockResolvedValueOnce({ school_name: " Tufts " } as never);
    const { result } = renderHook(() => useOwnSchoolName("u1"));
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(result.current).toBe("Tufts"));
    mocked.mockResolvedValueOnce({ school_name: "  " } as never);
    const other = renderHook(() => useOwnSchoolName("u2"));
    await waitFor(() => expect(other.result.current).toBeNull());
  });

  it("reads once per student, asks nothing while disabled, and stays unknown on a failed read", async () => {
    mocked.mockResolvedValue({ school_name: null } as never);
    renderHook(() => useOwnSchoolName("u1", false));
    expect(mocked).not.toHaveBeenCalled();
    const a = renderHook(() => useOwnSchoolName("u1"));
    const b = renderHook(() => useOwnSchoolName("u1"));
    await waitFor(() => expect(a.result.current).toBeNull());
    expect(b.result.current).toBeNull();
    expect(mocked).toHaveBeenCalledTimes(1);
    mocked.mockRejectedValueOnce(new Error("down"));
    const c = renderHook(() => useOwnSchoolName("u3"));
    await act(async () => { await Promise.resolve(); });
    expect(c.result.current).toBeUndefined();
  });

  it("a read started before a save never overwrites the saved school", async () => {
    let answer!: (v: unknown) => void;
    mocked.mockImplementationOnce(() => new Promise(r => { answer = r; }) as never);
    const { result } = renderHook(() => useOwnSchoolName("u1"));
    await waitFor(() => expect(mocked).toHaveBeenCalled());
    act(() => rememberOwnSchoolName("u1", "MIT"));
    await act(async () => { answer({ school_name: null }); await Promise.resolve(); });
    expect(result.current).toBe("MIT");
  });

  it("follows a school saved in Settings", async () => {
    mocked.mockResolvedValueOnce({ school_name: null } as never);
    const { result } = renderHook(() => useOwnSchoolName("u1"));
    await waitFor(() => expect(result.current).toBeNull());
    act(() => rememberOwnSchoolName("u1", "MIT"));
    expect(result.current).toBe("MIT");
  });
});

describe("showCatalog", () => {
  it("hides the catalog only for a typed school with no catalog course", () => {
    expect(showCatalog(undefined, [])).toBe(true);
    expect(showCatalog(null, [])).toBe(true);
    expect(showCatalog("Tufts", [])).toBe(false);
    expect(showCatalog("Tufts", [{ custom: true }])).toBe(false);
    // A BU student who typed "Boston University" keeps the catalog.
    expect(showCatalog("Boston University", [{ custom: false }])).toBe(true);
    expect(showCatalog("Boston University", [{}, { custom: true }])).toBe(true);
  });
});
