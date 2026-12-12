// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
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
