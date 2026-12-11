// @vitest-environment jsdom
/**
 * `useFinalCards` memoisation (#873).
 *
 * The hook builds the front/back pairs a commit sends. It used to memoise on
 * `validCardsOf(cards)`, a fresh array every render, so the memo never hit:
 * every unrelated re-render (a keystroke in the topic field) rebuilt the list,
 * reversed copies included, and gave `finalCards` a new identity.
 *
 * The assertion is on IDENTITY, not on contents: a test that only checked the
 * pairs would pass with the memo broken.
 */

import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ParsedCard } from "@/lib/flashcardParsers";
import { useFinalCards } from "./FlashcardImportModal";

vi.mock("@/lib/api", () => ({
  importCommit: vi.fn(),
  importCloze: vi.fn(),
  importCleanup: vi.fn(),
}));

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1" }),
}));

const DECK: ParsedCard[] = [
  { front: "Mitochondria", back: "Powerhouse of the cell", row: 1 },
  { front: "Ribosome", back: "Protein synthesis", row: 2 },
  { front: "", back: "no term", row: 3 },
];

describe("useFinalCards (#873)", () => {
  it("holds the same list across a re-render with the same deck", () => {
    const { result, rerender } = renderHook(
      ({ cards, reverse }: { cards: ParsedCard[]; reverse: boolean }) => useFinalCards(cards, reverse),
      { initialProps: { cards: DECK, reverse: false } },
    );
    const first = result.current;
    // Same deck, same switch — what an unrelated keystroke re-renders with.
    rerender({ cards: DECK, reverse: false });
    expect(result.current).toBe(first);
    rerender({ cards: DECK, reverse: false });
    expect(result.current).toBe(first);
  });

  it("drops the invalid rows and keeps the valid pairs", () => {
    const { result } = renderHook(() => useFinalCards(DECK, false));
    expect(result.current).toEqual([
      { front: "Mitochondria", back: "Powerhouse of the cell" },
      { front: "Ribosome", back: "Protein synthesis" },
    ]);
  });

  it("rebuilds when the reverse switch flips, each card followed by its flip", () => {
    const { result, rerender } = renderHook(
      ({ reverse }: { reverse: boolean }) => useFinalCards(DECK, reverse),
      { initialProps: { reverse: false } },
    );
    const base = result.current;
    rerender({ reverse: true });
    expect(result.current).not.toBe(base);
    expect(result.current).toEqual([
      { front: "Mitochondria", back: "Powerhouse of the cell" },
      { front: "Powerhouse of the cell", back: "Mitochondria" },
      { front: "Ribosome", back: "Protein synthesis" },
      { front: "Protein synthesis", back: "Ribosome" },
    ]);
  });

  it("rebuilds when the deck changes", () => {
    const { result, rerender } = renderHook(
      ({ cards }: { cards: ParsedCard[] }) => useFinalCards(cards, false),
      { initialProps: { cards: DECK } },
    );
    const base = result.current;
    rerender({ cards: [...DECK, { front: "Golgi", back: "Packages proteins", row: 4 }] });
    expect(result.current).not.toBe(base);
    expect(result.current).toHaveLength(3);
  });
});
