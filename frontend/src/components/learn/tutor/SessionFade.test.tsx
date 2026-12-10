// @vitest-environment jsdom
// The conversation moving from one session to another (owner, 2026-12-06): the
// old one fades out, then the new one fades and rises in; a session first
// coming on screen does not animate; reduced motion swaps at once.
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ reduced: false }));
vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  return { ...actual, useReducedMotion: () => fx.reduced };
});

import { SessionFade } from "./SessionFade";

afterEach(() => { cleanup(); fx.reduced = false; });

const fade = (sessionId: string | null, switching = false) => (
  <SessionFade sessionId={sessionId} switching={switching} className="fill">
    {sessionId ? <p data-testid={`log-${sessionId}`}>{sessionId}</p> : null}
  </SessionFade>
);
/** The element that wraps the conversation (the motion element, or the plain one). */
const wrapper = (id: string) => screen.getByTestId(`log-${id}`).parentElement as HTMLElement;

describe("SessionFade", () => {
  it("the first render is still", () => {
    render(fade("a"));
    expect(wrapper("a").style.opacity).not.toBe("0");
    expect(wrapper("a").className).toBe("fill");
  });

  it("another session: the old conversation stays while it fades out, then the new one comes in on its own", async () => {
    const { rerender } = render(fade("a"));
    rerender(fade("b"));
    // one at a time: the old log is fading out, the new one waits for it
    expect(screen.getByTestId("log-a")).toBeTruthy();
    expect(screen.queryByTestId("log-b")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("log-b")).toBeTruthy());
    expect(screen.queryByTestId("log-a")).toBeNull();
  });

  it("a switch the sidebar asked for fades the old one out while the screen is empty", async () => {
    const { rerender, container } = render(fade("a"));
    rerender(fade(null, true));
    expect(screen.getByTestId("log-a")).toBeTruthy(); // fading out
    await waitFor(() => expect(screen.queryByTestId("log-a")).toBeNull());
    expect(container.querySelector(".fill")?.textContent).toBe("");
    rerender(fade("b"));
    await waitFor(() => expect(screen.getByTestId("log-b")).toBeTruthy());
  });

  it("a session coming on screen with none before (a start) is not a switch: nothing fades, nothing remounts", () => {
    const { rerender } = render(
      <SessionFade sessionId={null} switching={false}><input data-testid="composer" /></SessionFade>,
    );
    const composer = screen.getByTestId("composer");
    rerender(<SessionFade sessionId="a" switching={false}><input data-testid="composer" /></SessionFade>);
    expect(screen.getByTestId("composer")).toBe(composer);
  });

  it("the same session re-rendering keeps its conversation mounted", () => {
    const { rerender } = render(fade("a"));
    const log = screen.getByTestId("log-a");
    rerender(fade("a"));
    expect(screen.getByTestId("log-a")).toBe(log);
  });

  it("reduced motion: the conversation swaps at once, nothing lingers", () => {
    fx.reduced = true;
    const { rerender } = render(fade("a"));
    rerender(fade("b"));
    expect(screen.queryByTestId("log-a")).toBeNull();
    expect(screen.getByTestId("log-b")).toBeTruthy();
    expect(wrapper("b").style.opacity).toBe("");
  });
});
