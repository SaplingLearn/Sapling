// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const user = vi.hoisted(() => ({ userId: "u1", userReady: true }));
vi.mock("@/context/UserContext", () => ({ useUser: () => user }));
const api = vi.hoisted(() => ({
  getDocuments: vi.fn(async () => ({ documents: [] })),
  getCourses: vi.fn(async () => ({ courses: [] })),
}));
vi.mock("@/lib/api", () => api);
vi.mock("@/lib/libraryApi", () => ({
  getFolders: vi.fn(async () => ({ folders: [] })),
  getTrashedDocuments: vi.fn(async () => ({ documents: [] })),
}));

import { cachedKeys } from "./readCache";
import { useScreenPrefetch } from "./useScreenPrefetch";

beforeEach(() => {
  user.userId = "u1";
  user.userReady = true;
  vi.clearAllMocks();
});

describe("useScreenPrefetch", () => {
  it("warms a nav destination's reads once, and skips what is cached", async () => {
    const { result } = renderHook(() => useScreenPrefetch());
    result.current("/library");
    expect(api.getDocuments).toHaveBeenCalledWith("u1");
    await vi.waitFor(() => expect(cachedKeys()).toContain("/api/documents/user/u1"));
    result.current("/library");
    expect(api.getDocuments).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a signed-in student, or for a screen with no reads", () => {
    user.userId = "";
    const { result } = renderHook(() => useScreenPrefetch());
    result.current("/library");
    result.current("/learn");
    expect(api.getDocuments).not.toHaveBeenCalled();
    expect(cachedKeys()).toEqual([]);
  });
});
