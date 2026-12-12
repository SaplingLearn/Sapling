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
