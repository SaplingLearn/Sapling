// @vitest-environment jsdom
/**
 * ManageCoursesModal tests (#360 review fixes):
 *
 * Add flow:
 *   1. `already_existed: true` responses show an informational "Already taken
 *      in <term>" toast — NOT a false success toast (the no-retake rule fired,
 *      nothing was created).
 *   2. A created enrollment still gets the success toast.
 *   3. The Add button is disabled while the add request is in flight, so a
 *      double-click can't race two enrollments.
 *
 * Semester tabs (default = All semesters; scoping is opt-in):
 *   4. The "All semesters" tab renders and is active by default (empty stored
 *      value = unscoped).
 *   5. Clicking a term persists it (localStorage) and activates its tab.
 *   6. Clicking "All semesters" clears the stored value back to unscoped.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import type { EnrolledCourse } from "@/lib/api";
import { ACTIVE_SEMESTER_STORAGE_KEY } from "@/lib/useActiveSemester";

vi.mock("@/lib/api", () => ({
  addCourse: vi.fn(),
  deleteCourse: vi.fn(),
  updateCourseColor: vi.fn(),
  onboardingCoursesSearch: vi.fn(async () => ({
    courses: [{ id: "c-bio", course_code: "BIO-101", course_name: "Biology" }],
  })),
}));

import { ManageCoursesModal } from "./ManageCoursesModal";
import { ToastProvider } from "./ToastProvider";
import { addCourse, deleteCourse, onboardingCoursesSearch } from "@/lib/api";

const mockedAddCourse = vi.mocked(addCourse);

function enrolled(code: string, term: string): EnrolledCourse {
  return {
    enrollment_id: `e-${code}`,
    course_id: `c-${code}`,
    course_code: code,
    course_name: code,
    school: "BU",
    department: "CS",
    color: null,
    nickname: null,
    node_count: 0,
    enrolled_at: "2025-08-25",
    term,
  };
}

function renderModal(courses: EnrolledCourse[] = []) {
  return render(
    <ToastProvider>
      <ManageCoursesModal
        open
        userId="u1"
        courses={courses}
        onClose={() => {}}
        onChanged={() => {}}
      />
    </ToastProvider>,
  );
}

const tab = (name: string) => screen.getByRole("button", { name });

/** The search results load behind a 200ms debounce; wait the Add button out. */
async function findAddButton() {
  return await screen.findByRole(
    "button",
    { name: /add/i },
    { timeout: 2000 },
  );
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ManageCoursesModal handleAdd", () => {
  it("shows an informational already-taken toast naming the term, not a success toast", async () => {
    mockedAddCourse.mockResolvedValue({
      course_id: "c-bio",
      already_existed: true,
      term: "Fall 2025",
    });

    renderModal();
    fireEvent.click(await findAddButton());

    await waitFor(() =>
      expect(screen.getByText("Already taken in Fall 2025")).toBeInTheDocument(),
    );
    expect(screen.queryByText(/^Added /)).toBeNull();
  });

  it("shows the success toast only when a row was created", async () => {
    mockedAddCourse.mockResolvedValue({
      course_id: "c-bio",
      already_existed: false,
    });

    renderModal();
    fireEvent.click(await findAddButton());

    await waitFor(() => expect(screen.getByText("Added BIO-101")).toBeInTheDocument());
    expect(screen.queryByText(/already taken/i)).toBeNull();
  });

  it("disables the Add button while the request is in flight", async () => {
    let release: (v: { course_id: string; already_existed: boolean }) => void;
    mockedAddCourse.mockImplementation(
      () => new Promise((resolve) => { release = resolve; }),
    );

    renderModal();
    const button = await findAddButton();
    fireEvent.click(button);

    await waitFor(() => expect(screen.getByText("Adding…")).toBeInTheDocument());
    expect((screen.getByText("Adding…") as HTMLButtonElement).disabled).toBe(true);
    // A second click while in flight must not fire another request.
    fireEvent.click(screen.getByText("Adding…"));
    expect(mockedAddCourse).toHaveBeenCalledTimes(1);

    release!({ course_id: "c-bio", already_existed: false });
    await waitFor(() => expect(screen.getByText("Added BIO-101")).toBeInTheDocument());
  });
});

describe("ManageCoursesModal semester tabs", () => {
  const courses = [enrolled("CS101", "Fall 2025"), enrolled("MATH210", "Spring 2026")];

  it("renders the All-semesters tab, active by default (empty stored value)", () => {
    renderModal(courses);

    expect(tab("All semesters")).toHaveAttribute("aria-pressed", "true");
    expect(tab("Fall 2025")).toHaveAttribute("aria-pressed", "false");
    expect(tab("Spring 2026")).toHaveAttribute("aria-pressed", "false");
    // All semesters → no term filter: both courses listed.
    expect(screen.getByText("Your courses")).toBeInTheDocument();
  });

  it("clicking a term persists it and activates its tab", () => {
    renderModal(courses);

    fireEvent.click(tab("Fall 2025"));

    expect(window.localStorage.getItem(ACTIVE_SEMESTER_STORAGE_KEY)).toBe("Fall 2025");
    expect(tab("Fall 2025")).toHaveAttribute("aria-pressed", "true");
    expect(tab("All semesters")).toHaveAttribute("aria-pressed", "false");
  });

  it("clicking All semesters clears the stored value back to unscoped", () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Spring 2026");
    renderModal(courses);

    expect(tab("Spring 2026")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(tab("All semesters"));

    expect(window.localStorage.getItem(ACTIVE_SEMESTER_STORAGE_KEY)).toBe("");
    expect(tab("All semesters")).toHaveAttribute("aria-pressed", "true");
    expect(tab("Spring 2026")).toHaveAttribute("aria-pressed", "false");
  });
});

describe("ManageCoursesModal course search (#769)", () => {
  it("a slow reply for an older query can't replace the newer query's results", async () => {
    type Reply = { courses: { id: string; course_code: string; course_name: string }[] };
    const pending: Record<string, (v: Reply) => void> = {};
    vi.mocked(onboardingCoursesSearch).mockImplementation(
      (q: string) =>
        q === "chem"
          ? Promise.resolve({ courses: [{ id: "c-chem", course_code: "CHEM-201", course_name: "Chemistry" }] })
          : new Promise<Reply>(res => { pending[q] = res; }),
    );
    renderModal();
    const input = screen.getByRole("searchbox", { name: "Search courses" });

    fireEvent.change(input, { target: { value: "bio" } });
    await waitFor(() => expect(pending.bio).toBeDefined(), { timeout: 2000 });
    fireEvent.change(input, { target: { value: "chem" } });
    expect(await screen.findByText("CHEM-201", undefined, { timeout: 2000 })).toBeInTheDocument();

    await act(async () => {
      pending.bio({ courses: [{ id: "c-bio", course_code: "BIO-101", course_name: "Biology" }] });
    });
    expect(screen.queryByText("BIO-101")).toBeNull();
    expect(screen.getByText("CHEM-201")).toBeInTheDocument();
  });
});

describe("ManageCoursesModal remove (#766)", () => {
  // CS101 taken in two terms: removing it from one tab must name THAT term so
  // the backend drops only its enrollment, never the other term's gradebook.
  const twoTerm = { ...enrolled("CS101", "Spring 2026"), terms: ["Fall 2025", "Spring 2026"] };

  const confirmRemove = () => {
    fireEvent.click(screen.getByTitle("Remove course"));
    fireEvent.click(screen.getByTitle("Click again to confirm"));
  };

  it("drops the enrollment for the tab being viewed", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2025");
    renderModal([twoTerm]);
    confirmRemove();
    await waitFor(() =>
      expect(vi.mocked(deleteCourse)).toHaveBeenCalledWith("u1", "c-CS101", "Fall 2025"),
    );
  });

  it("under All semesters, drops only the course's representative term", async () => {
    renderModal([twoTerm]);
    confirmRemove();
    await waitFor(() =>
      expect(vi.mocked(deleteCourse)).toHaveBeenCalledWith("u1", "c-CS101", "Spring 2026"),
    );
  });
});

// The colour picker offers its eight course colours and nothing else
// (owner, 2026-12-06): no free colour input, no hex field. A colour stored
// before that still renders as stored; it just matches no swatch.
describe("ManageCoursesModal colour picker", () => {
  const withColor = (color: string | null): EnrolledCourse => ({ ...enrolled("CS-112", "Fall 2026"), color });
  const swatches = () => Array.from(screen.getByRole("group", { name: "Color for CS-112" }).querySelectorAll("button"));

  it("offers the eight palette colours as buttons, and no free input", () => {
    const { container } = renderModal([withColor("#4e873c")]);
    expect(swatches().map((b) => b.getAttribute("aria-label"))).toEqual(
      ["Green", "Blue", "Rust", "Purple", "Ochre", "Rose", "Teal", "Charcoal"],
    );
    expect(container.ownerDocument.querySelector('input[type="color"]')).toBeNull();
    expect(screen.queryByDisplayValue("#4e873c")).toBeNull();
    expect(screen.getByRole("button", { name: "Green" })).toHaveAttribute("aria-pressed", "true");
  });

  it("saves a picked swatch", async () => {
    const { updateCourseColor } = await import("@/lib/api");
    vi.mocked(updateCourseColor).mockResolvedValue(undefined as never);
    renderModal([withColor("#4e873c")]);
    fireEvent.click(screen.getByRole("button", { name: "Teal" }));
    await waitFor(() => expect(updateCourseColor).toHaveBeenCalledWith("u1", "c-CS-112", "#3a7f77"));
    expect(screen.getByRole("button", { name: "Teal" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows a stored non-palette colour as stored, with no swatch pressed", () => {
    const { container } = renderModal([withColor("#c084fc")]);
    expect(swatches().every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
    const dot = container.ownerDocument.querySelector<HTMLElement>('[role="dialog"] span[aria-hidden].w-6');
    expect(dot?.style.background).toBe("rgb(192, 132, 252)");
  });
});
