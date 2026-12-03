// @vitest-environment jsdom
// The home's Recent artifacts skeleton: it takes the shape the card had last
// time on this browser, so the centred home does not move when the reads land.
import React from "react";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RecentArtifacts, RecentArtifactsSkeleton } from "./RecentArtifacts";
import type { Artifact } from "./model";
import { encodeShape, rememberRecentShape, shapeOf, UNSEEN_SHAPE, useRecentShape } from "./recentShape";

const DECK: Artifact = { kind: "flashcards", id: "cards:Trees", title: "Trees flashcards", topic: "Trees", cards: [] };
const NOTE = { kind: "notes", id: "note:n1", title: "Week 1" } as unknown as Artifact;

afterEach(() => { cleanup(); window.localStorage.clear(); });

describe("the Recent artifacts card's remembered shape", () => {
  it("is a tile per artifact, marking the ones with a kind line under the title", () => {
    // "Trees flashcards" already says its kind; "Week 1" gets "Notes" under it
    expect(shapeOf([DECK, NOTE])).toEqual([false, true]);
    expect(shapeOf(Array.from({ length: 9 }, () => DECK))).toHaveLength(3); // one row
  });

  it("is unknown before this browser has seen the course's card (the home waits for the reads)", () => {
    expect(renderHook(() => useRecentShape("u1", "cs")).result.current).toBeNull();
    expect(UNSEEN_SHAPE).toHaveLength(3); // the one-row guess once the wait is over
  });

  it("is what the course's card last showed, an empty card included", () => {
    rememberRecentShape("u1", "cs", encodeShape([false, true]));
    rememberRecentShape("u1", "bio", encodeShape([]));
    expect(renderHook(() => useRecentShape("u1", "cs")).result.current).toEqual([false, true]);
    expect(renderHook(() => useRecentShape("u1", "bio")).result.current).toEqual([]);
  });

  it("is the student's last home until the course is known, never another course's or another student's", () => {
    rememberRecentShape("u1", "cs", encodeShape([true]));
    expect(renderHook(() => useRecentShape("u1", null)).result.current).toEqual([true]);
    expect(renderHook(() => useRecentShape("u1", "math")).result.current).toBeNull();
    expect(renderHook(() => useRecentShape("u2", "cs")).result.current).toBeNull();
  });

  it("ignores a stored value it cannot read", () => {
    window.localStorage.setItem("sapling.tutor.recentShape", "{not json");
    expect(renderHook(() => useRecentShape("u1", "cs")).result.current).toBeNull();
  });
});

describe("RecentArtifactsSkeleton", () => {
  it("draws a tile per remembered tile in the card's own frame, with a kind line where there was one", () => {
    render(<><RecentArtifactsSkeleton shape={[false, true]} /><RecentArtifacts artifacts={[DECK, NOTE]} onOpen={() => {}} /></>);
    const skeleton = screen.getByTestId("chat-home-recent-skeleton");
    const card = screen.getByTestId("chat-home-recent-artifacts");
    expect(skeleton).toHaveAttribute("aria-busy", "true");
    expect(skeleton.className).toBe(card.className);
    const tiles = [...skeleton.querySelectorAll(":scope > div > div")];
    expect(tiles).toHaveLength(2);
    // the miniature and the title; the second tile has its kind line too
    expect(tiles.map((t) => t.children.length)).toEqual([2, 3]);
    expect(tiles[0]).toHaveTwStyle({ padding: "8px 8px 12px" });
  });

  it("draws nothing when the card was empty last time", () => {
    const { container } = render(<RecentArtifactsSkeleton shape={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
