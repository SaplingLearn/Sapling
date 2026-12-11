// @vitest-environment jsdom
/**
 * `?at=next`: the reader opens at the first section not read yet, once.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";

import type { GuideDetail } from "@/lib/studyGuide/types";

import { sectionAnchor } from "./readerModel";
import { useOpenAtNext } from "./useOpenAtNext";

const sections = (...ids: string[]) => ids.map(id => ({ id })) as unknown as GuideDetail["content"]["sections"];
const detail = (ids: string[], read: string[]) =>
  ({ content: { sections: sections(...ids) }, read_sections: read }) as unknown as GuideDetail;

const scrolled = vi.fn();

beforeEach(() => {
  scrolled.mockReset();
  for (const id of ["s1", "s2", "s3"]) {
    const el = document.createElement("section");
    el.id = sectionAnchor(id);
    el.scrollIntoView = () => scrolled(id);
    document.body.appendChild(el);
  }
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  window.history.replaceState(null, "", "/");
});

describe("useOpenAtNext", () => {
  it("scrolls to the first unread section and drops the marker", () => {
    window.history.replaceState(null, "", "/study/guide/g1?at=next");
    renderHook(() => useOpenAtNext(detail(["s1", "s2", "s3"], ["s1"]), true));
    expect(scrolled).toHaveBeenCalledWith("s2");
    expect(window.location.search).toBe("");
  });

  it("does nothing without the marker, or in the embedded reader", () => {
    window.history.replaceState(null, "", "/study/guide/g1");
    renderHook(() => useOpenAtNext(detail(["s1", "s2"], ["s1"]), true));
    window.history.replaceState(null, "", "/study/guide/g1?at=next");
    renderHook(() => useOpenAtNext(detail(["s1", "s2"], ["s1"]), false));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("stays at the top when the first section is next or every one is read", () => {
    window.history.replaceState(null, "", "/study/guide/g1?at=next");
    renderHook(() => useOpenAtNext(detail(["s1", "s2"], []), true));
    window.history.replaceState(null, "", "/study/guide/g1?at=next");
    renderHook(() => useOpenAtNext(detail(["s1", "s2"], ["s1", "s2"]), true));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it("waits for the outline of a guide still being written", () => {
    window.history.replaceState(null, "", "/study/guide/g1?at=next");
    const hook = renderHook(({ guide }) => useOpenAtNext(guide, true), { initialProps: { guide: detail([], []) } });
    expect(window.location.search).toBe("?at=next");
    hook.rerender({ guide: detail(["s1", "s3"], ["s1"]) });
    expect(scrolled).toHaveBeenCalledWith("s3");
  });
});
