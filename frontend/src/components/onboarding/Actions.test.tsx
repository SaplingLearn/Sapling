// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Actions } from "./chrome";

const props = { label: "Next", canNext: true, canBack: true, onNext: vi.fn(), onBack: vi.fn() };

describe("Actions across the phone breakpoint", () => {
  it("puts the phone row's Back before Next in the markup", () => {
    render(<Actions {...props} compact />);
    const [first, second] = screen.getAllByRole("button");
    expect(first).toHaveAttribute("data-testid", "onboarding-back");
    expect(second).toHaveAttribute("data-testid", "onboarding-continue");
  });

  it("keeps focus on the same action when the row is swapped", () => {
    const { rerender } = render(<Actions {...props} />);
    screen.getByTestId("onboarding-continue").focus();
    rerender(<Actions {...props} compact />);
    expect(document.activeElement).toBe(screen.getByTestId("onboarding-continue"));
    rerender(<Actions {...props} />);
    expect(document.activeElement).toBe(screen.getByTestId("onboarding-continue"));
  });

  it("leaves focus alone when it is elsewhere, such as in a field", () => {
    const { rerender } = render(
      <>
        <input aria-label="First name" />
        <Actions {...props} />
      </>,
    );
    screen.getByTestId("onboarding-continue").focus();
    screen.getByLabelText("First name").focus();
    rerender(
      <>
        <input aria-label="First name" />
        <Actions {...props} compact />
      </>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("First name"));
  });
});
