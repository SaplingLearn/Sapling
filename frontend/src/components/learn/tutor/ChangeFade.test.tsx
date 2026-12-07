// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ChangeFade } from "./ChangeFade";

afterEach(cleanup);

const page = (key: string) => <ChangeFade changeKey={key}><p data-testid="page">{key}</p></ChangeFade>;
/** The fade's start, as framer-motion paints it on mount: hidden, about to fade in. */
const fadingIn = () => screen.getByTestId("page").parentElement!.style.opacity === "0";

describe("ChangeFade", () => {
  it("does not animate what it first renders", () => {
    render(page("session"));
    expect(fadingIn()).toBe(false);
  });

  it("fades in a new key, with no copy of the old content left beside it", () => {
    const { rerender } = render(page("session"));
    rerender(page("home"));
    expect(screen.getAllByTestId("page")).toHaveLength(1);
    expect(screen.getByTestId("page")).toHaveTextContent("home");
    expect(fadingIn()).toBe(true);
  });

  // The Tutor boots on the session's key and then shows the home, so starting
  // a session is a change back to the first key: it cut (owner, 2026-12-03).
  it("fades in a change back to the first key", () => {
    const { rerender } = render(page("session"));
    rerender(page("home"));
    rerender(page("session"));
    expect(screen.getByTestId("page")).toHaveTextContent("session");
    expect(fadingIn()).toBe(true);
  });

  it("stays still when the same key renders again", () => {
    const { rerender } = render(page("session"));
    const first = screen.getByTestId("page");
    rerender(page("session"));
    expect(screen.getByTestId("page")).toBe(first);
    expect(fadingIn()).toBe(false);
  });
});
