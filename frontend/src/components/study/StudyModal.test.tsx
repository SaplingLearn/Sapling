// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import React from "react";
import { __resetScrollLocksForTests } from "@/lib/useScrollLock";
import { EXIT_MS, StudyModal } from "./StudyModal";

afterEach(() => {
  cleanup();
  __resetScrollLocksForTests();
  document.body.style.removeProperty("overflow-y");
  document.body.style.removeProperty("overflow-x");
});

function open(over: Partial<React.ComponentProps<typeof StudyModal>> = {}) {
  const onClose = vi.fn();
  const utils = render(
    <div data-testid="page">
      <StudyModal open onClose={onClose} label="Exams and deadlines" width={720} maxHeight={760} top={120} gap={16} {...over}>
        <button type="button">Save Dates</button>
      </StudyModal>
    </div>,
  );
  return { onClose, ...utils };
}

describe("StudyModal", () => {
  it("is a labelled modal dialog portalled to <body>, not inside the page", () => {
    open();
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    expect(dlg).toHaveAttribute("aria-modal", "true");
    // The scrim's old containing block was the hub: it must not be any more.
    expect(screen.getByTestId("page")).not.toContainElement(dlg);
    expect(screen.getByTestId("page")).not.toContainElement(screen.getByTestId("study-modal-backdrop"));
  });

  it("renders nothing while closed", () => {
    open({ open: false });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on Escape", () => {
    const { onClose } = open();
    fireEvent.keyDown(screen.getByRole("button", { name: "Save Dates" }), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes on a backdrop click but not on a click inside the card", () => {
    const { onClose } = open();
    fireEvent.click(screen.getByRole("button", { name: "Save Dates" }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("study-modal-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("plays its exit when closed: no longer a dialog at once, gone after EXIT_MS", () => {
    // The suite's default is reduced motion (vitest.setup.ts); this one moves.
    const mm = vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
    vi.useFakeTimers();
    const props = { onClose: vi.fn(), label: "Exams and deadlines", width: 720, maxHeight: 760, top: 120, gap: 16 };
    const { rerender } = render(<StudyModal open {...props}><button type="button">Save Dates</button></StudyModal>);
    expect(screen.getByRole("dialog", { name: "Exams and deadlines" })).toBeTruthy();
    rerender(<StudyModal open={false} {...props}><button type="button">Save Dates</button></StudyModal>);
    // Still drawn for the exit, but hidden and inert: not a dialog any more.
    expect(screen.queryByRole("dialog")).toBeNull();
    const leaving = screen.getByTestId("study-modal-closing");
    expect(leaving.getAttribute("aria-hidden")).toBe("true");
    expect(leaving.hasAttribute("inert")).toBe(true);
    act(() => { vi.advanceTimersByTime(EXIT_MS); });
    expect(screen.queryByTestId("study-modal-closing")).toBeNull();
    // Opened again mid-exit, it is a dialog again at once.
    rerender(<StudyModal open {...props}><button type="button">Save Dates</button></StudyModal>);
    expect(screen.getByRole("dialog", { name: "Exams and deadlines" })).toBeTruthy();
    vi.useRealTimers();
    mm.mockRestore();
  });

  it("with reduced motion, closes without an exit", () => {
    const mm = vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const props = { onClose: vi.fn(), label: "Exams and deadlines", width: 720, maxHeight: 760, top: 120, gap: 16 };
    const { rerender } = render(<StudyModal open {...props}><button type="button">Save Dates</button></StudyModal>);
    rerender(<StudyModal open={false} {...props}><button type="button">Save Dates</button></StudyModal>);
    expect(screen.queryByTestId("study-modal-closing")).toBeNull();
    mm.mockRestore();
  });

  it("locks the page's scroll container while open", () => {
    const { unmount } = open();
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("hidden");
    unmount();
    expect(document.body.style.getPropertyValue("overflow-y")).toBe("");
  });
});
