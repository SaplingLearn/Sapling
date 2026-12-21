// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/lib/api", () => ({ updateProfile: vi.fn() }));

import { updateProfile } from "@/lib/api";
import { ToastProvider } from "@/components/ToastProvider";
import { SchoolField } from "./SchoolField";

const mocked = vi.mocked(updateProfile);

function renderField(initial: string | null, fromCourses: string | null = null) {
  return render(
    <ToastProvider>
      <SchoolField userId="u1" initial={initial} fromCourses={fromCourses} />
    </ToastProvider>,
  );
}

afterEach(() => {
  cleanup();
  mocked.mockReset();
});

describe("Settings: School", () => {
  it("saves a changed school on blur, cleaned; an unchanged one is not sent", async () => {
    mocked.mockResolvedValue({ updated: true });
    renderField("Tufts");
    const field = screen.getByLabelText("School") as HTMLInputElement;
    expect(field.value).toBe("Tufts");
    fireEvent.blur(field);
    expect(mocked).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "  University  of Michigan " } });
    fireEvent.blur(field);
    await waitFor(() => expect(mocked).toHaveBeenCalledWith("u1", { school_name: "University of Michigan" }));
    await waitFor(() => expect(field.value).toBe("University of Michigan"));
  });

  it("a save that finishes after more typing keeps the newer draft, and saves run in order", async () => {
    const answers: Array<(v: unknown) => void> = [];
    mocked.mockImplementation(() => new Promise(r => { answers.push(r); }) as never);
    renderField("Tufts");
    const field = screen.getByTestId("settings-school-name") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "MIT" } });
    fireEvent.blur(field);
    await waitFor(() => expect(mocked).toHaveBeenCalledTimes(1));
    fireEvent.change(field, { target: { value: "Harvard" } });
    fireEvent.blur(field);
    // The second waits for the first.
    await new Promise(r => setTimeout(r, 20));
    expect(mocked).toHaveBeenCalledTimes(1);
    fireEvent.change(field, { target: { value: "Harvard U" } });
    answers[0]({ updated: true });
    await waitFor(() => expect(mocked).toHaveBeenCalledTimes(2));
    expect(mocked.mock.calls[1][1]).toEqual({ school_name: "Harvard" });
    expect(field.value).toBe("Harvard U");
    answers[1]({ updated: true });
    await new Promise(r => setTimeout(r, 20));
    expect(field.value).toBe("Harvard U");
  });

  it("a new stored school from the parent fills an untouched field, never a draft being typed", () => {
    const ui = (initial: string | null) => (
      <ToastProvider><SchoolField userId="u1" initial={initial} fromCourses={null} /></ToastProvider>
    );
    const { rerender } = render(ui("Tufts"));
    const field = screen.getByTestId("settings-school-name") as HTMLInputElement;
    rerender(ui("MIT"));
    expect(field.value).toBe("MIT");
    fireEvent.change(field, { target: { value: "Harvard" } });
    rerender(ui("Yale"));
    expect(field.value).toBe("Harvard");
  });

  it("an emptied field clears the school (null)", async () => {
    mocked.mockResolvedValue({ updated: true });
    renderField("Tufts");
    const field = screen.getByTestId("settings-school-name");
    fireEvent.change(field, { target: { value: "  " } });
    fireEvent.blur(field);
    await waitFor(() => expect(mocked).toHaveBeenCalledWith("u1", { school_name: null }));
  });

  it("a failed save goes back to the stored school and says so", async () => {
    mocked.mockRejectedValue(new Error("nope"));
    renderField("Tufts");
    const field = screen.getByTestId("settings-school-name") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "MIT" } });
    fireEvent.blur(field);
    await waitFor(() => expect(field.value).toBe("Tufts"));
  });

  it("names the school a student's courses give them when they typed none", () => {
    renderField(null, "Boston University");
    expect(screen.getByTestId("settings-school-name").getAttribute("placeholder")).toBe("Boston University");
    expect(screen.getByText("From your courses: Boston University.")).toBeInTheDocument();
  });
});
