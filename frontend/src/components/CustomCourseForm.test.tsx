// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CustomCourseForm } from "./CustomCourseForm";

afterEach(cleanup);

describe("CustomCourseForm", () => {
  it("clears after an add only when the fields still hold what was added", async () => {
    let finish!: (ok: boolean) => void;
    render(<CustomCourseForm testidPrefix="t" onAdd={() => new Promise<boolean>(r => { finish = r; })} />);
    const code = screen.getByTestId("t-code") as HTMLInputElement;
    const name = screen.getByTestId("t-name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Ethics" } });
    fireEvent.click(screen.getByTestId("t-add"));
    // Typed while the add is pending: kept.
    fireEvent.change(name, { target: { value: "Ethics II" } });
    finish(true);
    await waitFor(() => expect(screen.getByTestId("t-add").textContent).toBe("Add"));
    expect(name.value).toBe("Ethics II");
    expect(code).not.toHaveFocus();
  });

  it("clears and focuses the code field after an add nothing changed", async () => {
    render(<CustomCourseForm testidPrefix="t" onAdd={async () => true} />);
    const name = screen.getByTestId("t-name") as HTMLInputElement;
    fireEvent.change(name, { target: { value: "Ethics" } });
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(name.value).toBe(""));
    expect(screen.getByTestId("t-code")).toHaveFocus();
  });
});

describe("CustomCourseForm as an editor", () => {
  it("starts from the course, keeps its fields after a save, and Escape or Cancel closes it", async () => {
    const onAdd = vi.fn(async () => true);
    const onCancel = vi.fn();
    render(
      <CustomCourseForm
        testidPrefix="e" withCredits clearOnAdd={false} autoFocus addLabel="Save" onAdd={onAdd} onCancel={onCancel}
        initial={{ code: "PHIL 1", name: "Ethics", credits: 4 }}
      />,
    );
    const code = screen.getByTestId("e-code") as HTMLInputElement;
    expect(code).toHaveFocus();
    expect(screen.getByLabelText("Credits (optional)")).toHaveValue(4);
    fireEvent.change(screen.getByTestId("e-credits"), { target: { value: "2.5" } });
    fireEvent.click(screen.getByTestId("e-add"));
    expect(screen.getByTestId("e-status").textContent).toBe("Credits are a whole number from 1 to 12, or left empty.");
    expect(onAdd).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("e-credits"), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("e-add"));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith("PHIL 1", "Ethics", 3, null));
    expect(code.value).toBe("PHIL 1");
    fireEvent.keyDown(code, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("e-cancel"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe("CustomCourseForm: description", () => {
  it("is a labelled, described textarea sent trimmed, or null when empty", async () => {
    const onAdd = vi.fn(async () => true);
    render(
      <CustomCourseForm testidPrefix="d" withDescription clearOnAdd={false} onAdd={onAdd} initial={{ code: "", name: "Ethics", description: "Old" }} />,
    );
    const box = screen.getByLabelText("Description (optional)");
    expect(box).toHaveValue("Old");
    expect(box).toHaveAccessibleDescription("The tutor uses this to understand your course.");
    fireEvent.change(box, { target: { value: "  Seminar, weekly essays " } });
    fireEvent.click(screen.getByTestId("d-add"));
    await waitFor(() => expect(onAdd).toHaveBeenCalledWith("", "Ethics", null, "Seminar, weekly essays"));
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.click(screen.getByTestId("d-add"));
    await waitFor(() => expect(onAdd).toHaveBeenLastCalledWith("", "Ethics", null, null));
  });
});

describe("CustomCourseForm: Escape and a pending save", () => {
  it("Escape in the description closes the form only, never what is around it", () => {
    const onCancel = vi.fn();
    const outer = vi.fn();
    render(
      <div onKeyDown={outer}>
        <CustomCourseForm testidPrefix="x" withDescription onAdd={() => true} onCancel={onCancel} />
      </div>,
    );
    const box = screen.getByTestId("x-description");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(outer).toHaveBeenCalledTimes(1); // only the Enter reached it
  });

  it("with lockWhileBusy the fields are read-only while the save runs", async () => {
    let finish!: (ok: boolean) => void;
    render(
      <CustomCourseForm
        testidPrefix="l" withCredits withDescription lockWhileBusy clearOnAdd={false}
        initial={{ code: "", name: "Ethics" }} onAdd={() => new Promise<boolean>(r => { finish = r; })}
      />,
    );
    fireEvent.click(screen.getByTestId("l-add"));
    for (const id of ["l-code", "l-name", "l-credits", "l-description"]) {
      await waitFor(() => expect(screen.getByTestId(id)).toHaveAttribute("readonly"));
    }
    finish(false);
    await waitFor(() => expect(screen.getByTestId("l-name")).not.toHaveAttribute("readonly"));
  });
});
