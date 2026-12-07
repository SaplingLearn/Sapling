// @vitest-environment jsdom
/**
 * The review embedded in another surface (the Tutor's artifacts pane): the
 * same deck, ratings through the same call (so the schedule is Flashcards'
 * own), its keys heard only inside it, no way back to the sets, and one link
 * out to Flashcards.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ rateFlashcard: vi.fn(), deleteFlashcard: vi.fn() }));

import { deleteFlashcard, rateFlashcard } from "@/lib/api";
import { ToastProvider } from "../../ToastProvider";
import type { Card } from "../home/flashcardsModel";
import { OPEN_IN_FLASHCARDS, Review } from "./Review";

const card = (id: string): Card => ({ id, topic: "Trees", front: `Q-${id}`, back: `A-${id}`, course_id: "cs" });

function Embedded({ deck: initial, href = "/flashcards?course=cs", inChat = false }: { deck: Card[]; href?: string | null; inChat?: boolean }) {
  const [deck, setDeck] = React.useState(initial);
  return (
    <ToastProvider>
      <input data-testid="chat-box" />
      <Review deck={deck} accent="var(--brand-forest)" fromHome={false} onRated={() => {}}
        onDeleted={id => setDeck(d => d.filter(c => c.id !== id))} embedded={{ href, inChat }} />
    </ToastProvider>
  );
}

const root = () => screen.getByTestId("flashcards-review-embedded");
const inner = () => screen.getByTestId("flashcards-card");
/** The card's own button (the motion wrapper round `flashcards-card`). */
const cardButton = () => inner().parentElement as HTMLElement;
const faces = () => Array.from(inner().children) as HTMLElement[];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(rateFlashcard).mockResolvedValue({ ok: true });
  vi.mocked(deleteFlashcard).mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("Review, embedded", () => {
  it("hears its keys only inside itself: the page around it keeps Space and the digits", () => {
    render(<Embedded deck={[card("a"), card("b")]} />);
    act(() => { fireEvent.keyDown(window, { key: " ", code: "Space" }); });
    expect(inner().getAttribute("data-flipped")).toBe("false");
    act(() => { fireEvent.keyDown(root(), { key: " ", code: "Space" }); });
    expect(inner().getAttribute("data-flipped")).toBe("true");
  });

  it("rates through Flashcards' own call and moves on, then ends with no way back to the sets", async () => {
    render(<Embedded deck={[card("a")]} />);
    fireEvent.click(inner());
    await waitFor(() => expect(screen.getByTitle(/\(press 3\)/)).toBeEnabled());
    await act(async () => { fireEvent.click(screen.getByTitle(/\(press 3\)/)); });
    expect(rateFlashcard).toHaveBeenCalledWith("u1", "a", 3);
    expect(await screen.findByTestId("flashcards-summary")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /All sets/ })).toBeNull();
    expect(screen.queryByTestId("flashcards-review-study")).toBeNull();
    expect(screen.getAllByRole("link", { name: OPEN_IN_FLASHCARDS })).toHaveLength(1);
  });

  it("links out once, to the deck in Flashcards, and not at all when Flashcards is hidden", () => {
    render(<Embedded deck={[card("a")]} />);
    expect(screen.getByTestId("flashcards-review-open").getAttribute("href")).toBe("/flashcards?course=cs");
    cleanup();
    render(<Embedded deck={[card("a")]} href={null} />);
    expect(screen.queryByTestId("flashcards-review-open")).toBeNull();
  });

  it("a deck whose last card is deleted says so without offering the sets", async () => {
    render(<Embedded deck={[card("a")]} />);
    await act(async () => { fireEvent.click(screen.getByTitle("Delete this card")); });
    expect(deleteFlashcard).toHaveBeenCalledWith("u1", "a");
    expect(await screen.findByText("No cards left here")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back to all sets" })).toBeNull();
  });

  it("the card is a button a keyboard reaches: Enter flips it, and only the face that is up is read", () => {
    render(<Embedded deck={[card("a")]} />);
    const button = cardButton();
    expect(button).toHaveAttribute("role", "button");
    expect(button).toHaveAttribute("tabindex", "0");
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(faces().map(f => f.getAttribute("aria-hidden"))).toEqual([null, "true"]);
    act(() => { fireEvent.keyDown(button, { key: "Enter" }); });
    expect(inner().getAttribute("data-flipped")).toBe("true");
    expect(button).toHaveAttribute("aria-pressed", "true");
    expect(faces().map(f => f.getAttribute("aria-hidden"))).toEqual(["true", null]);
  });

  it("Space on one of its own buttons presses that button, not the card", () => {
    render(<Embedded deck={[card("a"), card("b")]} />);
    act(() => { fireEvent.keyDown(screen.getByTestId("flashcards-review-next"), { key: " ", code: "Space" }); });
    expect(inner().getAttribute("data-flipped")).toBe("false");
    act(() => { fireEvent.keyDown(screen.getByTestId("flashcards-review-next"), { key: "ArrowRight" }); });
    expect(screen.getByText("Card 2 of 2")).toBeTruthy();
  });

  it("Back and Next move between cards without rating, and stop at either end", () => {
    render(<Embedded deck={[card("a"), card("b")]} />);
    expect(screen.getByTestId("flashcards-review-back")).toBeDisabled();
    fireEvent.click(screen.getByTestId("flashcards-review-next"));
    expect(screen.getByText("Card 2 of 2")).toBeTruthy();
    expect(screen.getByTestId("flashcards-review-next")).toBeDisabled();
    fireEvent.click(screen.getByTestId("flashcards-review-back"));
    expect(screen.getByText("Card 1 of 2")).toBeTruthy();
    expect(rateFlashcard).not.toHaveBeenCalled();
  });

  it("keeps the focus its keys need when the rated card goes away, through to the end of the deck", async () => {
    render(<Embedded deck={[card("a"), card("b")]} />);
    cardButton().focus();
    act(() => { fireEvent.keyDown(document.activeElement!, { key: " ", code: "Space" }); });
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: "3" }); });
    await waitFor(() => expect(screen.getByText("Card 2 of 2")).toBeTruthy());
    expect(document.activeElement).toBe(cardButton());
    act(() => { fireEvent.keyDown(document.activeElement!, { key: " ", code: "Space" }); });
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: "1" }); });
    await screen.findByTestId("flashcards-summary");
    expect(document.activeElement).toBe(screen.getByText("Deck complete"));
  });

  it("lets the focus go once the student has clicked away", async () => {
    render(<Embedded deck={[card("a"), card("b")]} />);
    cardButton().focus();
    fireEvent.pointerDown(document.body);
    (document.activeElement as HTMLElement).blur();
    fireEvent.click(screen.getByTestId("flashcards-review-next"));
    expect(document.activeElement).toBe(document.body);
  });

  it("in a chat: no delete, no shortcut line, and only the card takes keys (the arrows and digits stay the page's)", async () => {
    render(<Embedded deck={[card("a"), card("b")]} href={null} inChat />);
    expect(root().getAttribute("data-in-chat")).toBe("true");
    expect(screen.queryByText("Delete card")).toBeNull();
    expect(screen.queryByText(/Space flips/)).toBeNull();
    expect(screen.getByText("Click to see the answer")).toBeTruthy();
    // the review around the card hears nothing
    act(() => { fireEvent.keyDown(root(), { key: " ", code: "Space" }); });
    act(() => { fireEvent.keyDown(root(), { key: "ArrowRight", code: "ArrowRight" }); });
    expect(inner().getAttribute("data-flipped")).toBe("false");
    expect(screen.getByText("Card 1 of 2")).toBeTruthy();
    // the card itself flips on Space or Enter
    act(() => { fireEvent.keyDown(cardButton(), { key: " ", code: "Space" }); });
    expect(inner().getAttribute("data-flipped")).toBe("true");
    act(() => { fireEvent.keyDown(root(), { key: "3", code: "Digit3" }); });
    expect(rateFlashcard).not.toHaveBeenCalled();
  });
});
