// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { StatusDot } from "./StatusDot";

afterEach(cleanup);

describe("StatusDot", () => {
  it("says the state in words, with a decorative dot of its tone", () => {
    render(<StatusDot tone="attention" testid="s">Sign in again</StatusDot>);
    const el = screen.getByTestId("s");
    expect(el).toHaveTextContent("Sign in again");
    expect(el).toHaveAttribute("data-tone", "attention");
    const dot = el.querySelector("[aria-hidden]");
    expect(dot).not.toBeNull();
    expect(dot).toHaveTextContent("");
  });

  it("is 13px in a header and 12px in a list", () => {
    render(
      <>
        <StatusDot tone="ok" testid="md">Connected</StatusDot>
        <StatusDot tone="off" size="sm" testid="sm">Not linked</StatusDot>
      </>,
    );
    expect(screen.getByTestId("md")).toHaveTwStyle({ fontSize: "13px" });
    expect(screen.getByTestId("sm")).toHaveTwStyle({ fontSize: "12px" });
  });
});
