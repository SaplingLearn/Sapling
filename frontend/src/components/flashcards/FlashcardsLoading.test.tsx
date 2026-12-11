// @vitest-environment jsdom
/**
 * Flashcards' route skeleton matches the page it opens on: the list in
 * outline, or (the Study hub handing off to a review, `start=1`) the
 * activity frame over the review in outline, arriving as the hub's tools do.
 */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { ToastProvider } from "@/components/ToastProvider";
import { markToolHandoff, resetToolHandoff } from "@/lib/toolArrival";

import { FlashcardsLoading } from "./FlashcardsLoading";

afterEach(() => {
  cleanup();
  resetToolHandoff();
});

const renderLoading = () => render(<ToastProvider><FlashcardsLoading /></ToastProvider>);

describe("FlashcardsLoading", () => {
  it("opens on the list in outline, with no arrival of its own", () => {
    renderLoading();
    expect(screen.getByTestId("flashcards-skeleton")).toBeTruthy();
    expect(screen.queryByTestId("flashcards-arriving-skeleton")).toBeNull();
    expect(document.querySelector(".tool-enter")).toBeNull();
  });

  it("handed off from the hub to a review, opens on the review's frame and arrives", () => {
    markToolHandoff("/flashcards?course=c1&start=1");
    renderLoading();
    const frame = screen.getByTestId("flashcards-arriving-skeleton");
    expect(frame.className).toContain("tool-enter");
    expect(screen.getByRole("heading", { name: "Flashcards" })).toBeTruthy();
    expect(screen.queryByTestId("flashcards-skeleton")).toBeNull();
  });

  it("handed off to the sets page, opens on the list as before", () => {
    markToolHandoff("/flashcards?course=c1");
    renderLoading();
    expect(screen.getByTestId("flashcards-skeleton")).toBeTruthy();
  });
});
