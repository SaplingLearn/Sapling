// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  READ_CACHE_LIMIT,
  cachedKeys,
  clearReadCache,
  invalidateReads,
  prefetchRead,
  setCached,
  useCachedRead,
} from "./readCache";
import { invalidateForWrite } from "./readCacheRules";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mountRead = <T,>(key: string | null, read: () => Promise<T>) =>
  renderHook(({ k }) => useCachedRead<T>(k, read), { initialProps: { k: key } });

describe("useCachedRead", () => {
  it("has no data until the first answer, then caches it", async () => {
    const read = vi.fn().mockResolvedValue({ n: 1 });
    const { result } = mountRead("/api/a", read);
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.data).toEqual({ n: 1 }));
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("serves a cached answer on the FIRST render of a later mount and revalidates", async () => {
    const first = mountRead("/api/a", vi.fn().mockResolvedValue("old"));
    await waitFor(() => expect(first.result.current.data).toBe("old"));
    first.unmount();

    const next = deferred<string>();
    const read = vi.fn(() => next.promise);
    const renders: Array<string | undefined> = [];
    const { result } = renderHook(() => {
      const r = useCachedRead("/api/a", read);
      renders.push(r.data);
      return r;
    });
    expect(renders[0]).toBe("old");
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.current.refreshing).toBe(true);
    await act(async () => next.resolve("new"));
    expect(result.current.data).toBe("new");
    expect(result.current.refreshing).toBe(false);
  });

  it("keeps the data and reports the error when a refresh fails", async () => {
    const first = mountRead("/api/a", vi.fn().mockResolvedValue("kept"));
    await waitFor(() => expect(first.result.current.data).toBe("kept"));
    first.unmount();

    const boom = new Error("down");
    const { result } = mountRead("/api/a", vi.fn().mockRejectedValue(boom));
    await waitFor(() => expect(result.current.error).toBe(boom));
    expect(result.current.data).toBe("kept");
  });

  it("reads nothing for a null key", () => {
    const read = vi.fn();
    const { result } = mountRead(null, read);
    expect(read).not.toHaveBeenCalled();
    expect(result.current.data).toBeUndefined();
  });

  it("joins a read already in flight (a hover prefetch)", async () => {
    const pending = deferred<number>();
    const prefetch = vi.fn(() => pending.promise);
    prefetchRead("/api/a", prefetch);
    const read = vi.fn().mockResolvedValue(2);
    const { result } = mountRead("/api/a", read);
    expect(read).not.toHaveBeenCalled();
    await act(async () => pending.resolve(1));
    expect(result.current.data).toBe(1);
  });

  it("drops an answer that lands after the cache was cleared", async () => {
    const pending = deferred<string>();
    const { result } = mountRead("/api/a", () => pending.promise);
    act(() => clearReadCache());
    await act(async () => pending.resolve("previous student"));
    expect(result.current.data).toBeUndefined();
    expect(cachedKeys()).toEqual([]);
  });

  it("applies an optimistic edit", async () => {
    const { result } = mountRead("/api/list", vi.fn().mockResolvedValue(["a", "b"]));
    await waitFor(() => expect(result.current.data).toEqual(["a", "b"]));
    act(() => setCached<string[]>("/api/list", (prev) => prev?.filter((x) => x !== "a")));
    expect(result.current.data).toEqual(["b"]);
  });
});

describe("invalidation", () => {
  it("drops an unmounted key and refreshes a mounted one in place", async () => {
    const gone = mountRead("/api/documents/user/u1", vi.fn().mockResolvedValue("docs"));
    await waitFor(() => expect(gone.result.current.data).toBe("docs"));
    gone.unmount();

    const read = vi.fn().mockResolvedValueOnce("graph v1").mockResolvedValueOnce("graph v2");
    const { result } = mountRead("/api/graph/u1", read);
    await waitFor(() => expect(result.current.data).toBe("graph v1"));

    act(() => invalidateReads(["/api/documents/", "/api/graph/"]));
    expect(cachedKeys()).not.toContain("/api/documents/user/u1");
    // Still on screen: no skeleton, the old answer stays until the new one lands.
    expect(result.current.data).toBe("graph v1");
    await waitFor(() => expect(result.current.data).toBe("graph v2"));
  });

  it("discards a read in flight when a write drops its key", async () => {
    const stale = deferred<string>();
    prefetchRead("/api/quiz/attempts?u=1", () => stale.promise);
    invalidateReads(["/api/quiz/"]);
    await act(async () => stale.resolve("before the submit"));
    expect(cachedKeys()).toEqual([]);
  });

  it("a write with a narrow rule drops only what it names", async () => {
    setCached("/api/notes/user/u1", () => ["n"]);
    setCached("/api/graph/u1", () => ["g"]);
    invalidateForWrite("PATCH", "/api/notes/n1");
    expect(cachedKeys()).toEqual(["/api/graph/u1"]);
  });

  it("a tutor turn drops nothing", () => {
    setCached("/api/graph/u1", () => ["g"]);
    invalidateForWrite("POST", "/api/learn/chat/stream");
    expect(cachedKeys()).toEqual(["/api/graph/u1"]);
  });

  it("a write no rule names drops everything", () => {
    setCached("/api/graph/u1", () => ["g"]);
    setCached("/api/notes/user/u1", () => ["n"]);
    invalidateForWrite("POST", "/api/something-new/u1");
    expect(cachedKeys()).toEqual([]);
  });

  it("a GET writes nothing", () => {
    setCached("/api/graph/u1", () => ["g"]);
    invalidateForWrite(undefined, "/api/graph/u1");
    invalidateForWrite("GET", "/api/anything");
    expect(cachedKeys()).toEqual(["/api/graph/u1"]);
  });
});

describe("LRU", () => {
  it(`keeps at most ${READ_CACHE_LIMIT} keys, least recently used out first`, () => {
    for (let i = 0; i <= READ_CACHE_LIMIT; i++) setCached(`/api/k${i}`, () => i);
    const keys = cachedKeys();
    expect(keys).toHaveLength(READ_CACHE_LIMIT);
    expect(keys).not.toContain("/api/k0");
    expect(keys).toContain(`/api/k${READ_CACHE_LIMIT}`);
  });

  it("never evicts a key on screen", async () => {
    const { result } = mountRead("/api/on-screen", vi.fn().mockResolvedValue("x"));
    await waitFor(() => expect(result.current.data).toBe("x"));
    for (let i = 0; i < READ_CACHE_LIMIT + 5; i++) setCached(`/api/k${i}`, () => i);
    expect(cachedKeys()).toContain("/api/on-screen");
  });
});

describe("reload", () => {
  it("supersedes an older read in flight: its late answer is dropped", async () => {
    const first = deferred<string>();
    const read = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValueOnce("after the save");
    const { result } = mountRead("/api/calendar/all/u1", read);
    await act(async () => { await result.current.reload(); });
    expect(result.current.data).toBe("after the save");
    await act(async () => first.resolve("before the save"));
    expect(result.current.data).toBe("after the save");
  });

  it("joins a write's own refresh instead of reading twice", async () => {
    const read = vi.fn().mockResolvedValue("v");
    const { result } = mountRead("/api/notes/user/u1", read);
    await waitFor(() => expect(result.current.data).toBe("v"));
    act(() => invalidateReads(["/api/notes/"]));
    await act(async () => { await result.current.reload(); });
    expect(read).toHaveBeenCalledTimes(2);
  });
});
