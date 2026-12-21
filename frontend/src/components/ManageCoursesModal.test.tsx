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
 *
 * Term rollover (the term list from /api/semesters):
 *   7. Terms still open for enrollment get a tab the student holds nothing in.
 *   8. An add goes to the viewed term, or to the enroll term from "All
 *      semesters" and from an ended term's tab; the add area names it.
 *   9. Without a term list the modal behaves as before.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import type { EnrolledCourse, SemestersResponse } from "@/lib/api";
import { resetSemestersCache } from "@/lib/semesters";
import { ACTIVE_SEMESTER_STORAGE_KEY } from "@/lib/useActiveSemester";

vi.mock("@/lib/api", () => ({
  addCourse: vi.fn(),
  addCustomCourse: vi.fn(),
  updateCustomCourse: vi.fn(),
  // The student's own profile: no typed school (a BU student) unless a test says so.
  fetchPublicProfile: vi.fn(async () => ({ school_name: null })),
  deleteCourse: vi.fn(),
  updateCourseColor: vi.fn(),
  // Default: the term list is unreachable, so the modal behaves as it did
  // before it asked for one. The rollover tests below supply a list.
  getSemesters: vi.fn(async () => { throw new Error("no term list"); }),
  onboardingCoursesSearch: vi.fn(async () => ({
    courses: [{ id: "c-bio", course_code: "BIO-101", course_name: "Biology" }],
  })),
}));

import { ManageCoursesModal } from "./ManageCoursesModal";
import { ToastProvider } from "./ToastProvider";
import { ApiError } from "@/lib/apiError";
import crisisFixture from "@/test-utils/crisisSupport.json";
import {
  addCourse, addCustomCourse, deleteCourse, fetchPublicProfile, getSemesters, onboardingCoursesSearch,
  updateCustomCourse,
} from "@/lib/api";
import { resetOwnSchoolNameCache } from "@/lib/useOwnSchoolName";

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

/** The search results load behind a 200ms debounce; wait the Add button out
 *  (a result's "Add", not the own-course form's "Add course"). */
async function findAddButton() {
  return await screen.findByRole(
    "button",
    { name: /^\s*add\s*$/i },
    { timeout: 2000 },
  );
}

beforeEach(() => {
  resetOwnSchoolNameCache();
  window.localStorage.clear();
  resetSemestersCache();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ManageCoursesModal: add your own course", () => {
  it("has no disabled 'Personal learning' placeholder any more", () => {
    renderModal();
    expect(screen.queryByText(/personal learning/i)).toBeNull();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });

  it("sends the typed code and name, says it was added, and clears the form", async () => {
    vi.mocked(addCustomCourse).mockResolvedValue({ course_id: "c-own", already_existed: false });
    renderModal();
    const add = screen.getByTestId("manage-courses-custom-add");
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Code (optional)"), { target: { value: " CHEM 101 " } });
    fireEvent.change(screen.getByLabelText("Course name"), { target: { value: "General Chemistry" } });
    expect(add).not.toBeDisabled();
    fireEvent.click(add);
    await waitFor(() => expect(screen.getByText("Added CHEM 101")).toBeInTheDocument());
    expect(addCustomCourse).toHaveBeenCalledWith("u1", expect.objectContaining({
      course_code: "CHEM 101", course_name: "General Chemistry", color: expect.any(String),
    }));
    expect(screen.getByTestId("manage-courses-custom-name")).toHaveValue("");
    expect(screen.getByTestId("manage-courses-custom-code")).toHaveFocus();
  });

  it("a course with no code is named by its name", async () => {
    vi.mocked(addCustomCourse).mockResolvedValue({ course_id: "c-own", already_existed: true });
    renderModal();
    fireEvent.change(screen.getByTestId("manage-courses-custom-name"), { target: { value: "Writing Seminar" } });
    fireEvent.keyDown(screen.getByTestId("manage-courses-custom-name"), { key: "Enter" });
    await waitFor(() => expect(screen.getByText("Writing Seminar is already in your courses")).toBeInTheDocument());
    expect(vi.mocked(addCustomCourse).mock.calls[0][1].course_code).toBe("");
  });

  it("a student who typed their own school gets no catalog search, only the form", async () => {
    vi.mocked(fetchPublicProfile).mockResolvedValueOnce({ school_name: "University of Michigan" } as never);
    renderModal();
    // Unknown at first: the catalog, as for a BU student.
    expect(screen.getByTestId("manage-courses-search")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("manage-courses-search")).toBeNull());
    expect(fetchPublicProfile).toHaveBeenCalledWith("u1");
    expect(screen.getByTestId("manage-courses-custom-name")).toBeInTheDocument();
    expect(screen.getByTestId("manage-courses-custom-note").textContent).not.toMatch(/search/i);
    // No catalog request goes out for this student.
    vi.mocked(onboardingCoursesSearch).mockClear();
    await new Promise(r => setTimeout(r, 300));
    expect(onboardingCoursesSearch).not.toHaveBeenCalled();
  });

  it("no typed school and no catalog course (courses later, or only own ones) keeps the catalog", async () => {
    vi.mocked(fetchPublicProfile).mockResolvedValueOnce({ school_name: null } as never);
    renderModal([{ ...enrolled("", "Fall 2025"), course_name: "Writing Seminar", custom: true }]);
    await waitFor(() => expect(fetchPublicProfile).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.getByTestId("manage-courses-search")).toBeInTheDocument();
    cleanup();
    renderModal([]);
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.getByTestId("manage-courses-search")).toBeInTheDocument();
  });

  it("a typed school with a catalog course enrolled keeps the catalog", async () => {
    vi.mocked(fetchPublicProfile).mockResolvedValueOnce({ school_name: "Boston University" } as never);
    renderModal([enrolled("CS-112", "Fall 2025")]);
    await waitFor(() => expect(fetchPublicProfile).toHaveBeenCalled());
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(screen.getByTestId("manage-courses-search")).toBeInTheDocument();
  });

  it("sends the credits typed with an own course, and refuses ones that aren't whole numbers up to 12", async () => {
    vi.mocked(addCustomCourse).mockResolvedValue({ course_id: "c-own", already_existed: false });
    renderModal();
    fireEvent.change(screen.getByTestId("manage-courses-custom-name"), { target: { value: "Ethics" } });
    fireEvent.change(screen.getByTestId("manage-courses-custom-credits"), { target: { value: "13" } });
    fireEvent.click(screen.getByTestId("manage-courses-custom-add"));
    expect(screen.getByTestId("manage-courses-custom-status").textContent).toMatch(/whole number from 1 to 12/);
    fireEvent.change(screen.getByTestId("manage-courses-custom-credits"), { target: { value: "3.5" } });
    fireEvent.click(screen.getByTestId("manage-courses-custom-add"));
    expect(addCustomCourse).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("manage-courses-custom-credits"), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("manage-courses-custom-add"));
    await waitFor(() => expect(addCustomCourse).toHaveBeenCalledWith("u1", expect.objectContaining({ course_name: "Ethics", credits: 3 })));
    // The add form has no description: that is the editor's.
    expect(screen.queryByTestId("manage-courses-custom-description")).toBeNull();
  });

  it("edits an own course in place: only what changed, a clash said in the form, focus back on Edit", async () => {
    const own = { ...enrolled("PHIL 1", "Fall 2025"), course_id: "c-own", course_name: "Ethics", custom: true, credits: 4 };
    const changed = vi.fn();
    render(
      <ToastProvider>
        <ManageCoursesModal open userId="u1" courses={[own, enrolled("CS-112", "Fall 2025")]} onClose={() => {}} onChanged={changed} />
      </ToastProvider>,
    );
    // Only the student's own course has an Edit.
    expect(screen.queryByTestId("manage-courses-edit-c-CS-112")).toBeNull();
    const edit = screen.getByTestId("manage-courses-edit-c-own");
    fireEvent.click(edit);
    expect(edit).toHaveAttribute("aria-expanded", "true");
    const code = screen.getByTestId("manage-courses-edit-code");
    await waitFor(() => expect(code).toHaveFocus());
    expect(code).toHaveValue("PHIL 1");
    expect(screen.getByTestId("manage-courses-edit-credits")).toHaveValue(4);
    fireEvent.change(screen.getByTestId("manage-courses-edit-name"), { target: { value: "Applied Ethics" } });
    vi.mocked(updateCustomCourse).mockRejectedValueOnce(
      new ApiError("conflict", 409, { code: "course_exists" }),
    );
    fireEvent.click(screen.getByTestId("manage-courses-edit-add"));
    await waitFor(() => expect(screen.getByTestId("manage-courses-edit-status").textContent)
      .toBe("You already have a course with that code and name."));
    expect(updateCustomCourse).toHaveBeenCalledWith("u1", "c-own", { course_name: "Applied Ethics" });
    vi.mocked(updateCustomCourse).mockResolvedValueOnce(
      { course_id: "c-own", course_code: "PHIL 1", course_name: "Applied Ethics 2", credits: null, custom: true },
    );
    fireEvent.change(screen.getByTestId("manage-courses-edit-name"), { target: { value: "Applied Ethics 2" } });
    fireEvent.change(screen.getByTestId("manage-courses-edit-credits"), { target: { value: "" } });
    fireEvent.change(screen.getByTestId("manage-courses-edit-description"), { target: { value: " Weekly essays " } });
    fireEvent.click(screen.getByTestId("manage-courses-edit-add"));
    await waitFor(() => expect(screen.queryByTestId("manage-courses-edit-code")).toBeNull());
    expect(updateCustomCourse).toHaveBeenLastCalledWith("u1", "c-own", { course_name: "Applied Ethics 2", credits: null, description: "Weekly essays" });
    expect(changed).toHaveBeenCalled();
    await waitFor(() => expect(edit).toHaveFocus());
  });

  it("an edit's save that finishes after Cancel and a fresh Edit leaves the new editor open", async () => {
    const own = { ...enrolled("PHIL 1", "Fall 2025"), course_id: "c-own", course_name: "Ethics", custom: true, credits: 4 };
    let finish!: (v: unknown) => void;
    vi.mocked(updateCustomCourse).mockImplementationOnce(() => new Promise(r => { finish = r; }) as never);
    const changed = vi.fn();
    render(
      <ToastProvider>
        <ManageCoursesModal open userId="u1" courses={[own]} onClose={() => {}} onChanged={changed} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByTestId("manage-courses-edit-c-own"));
    fireEvent.change(screen.getByTestId("manage-courses-edit-name"), { target: { value: "Applied Ethics" } });
    fireEvent.click(screen.getByTestId("manage-courses-edit-add"));
    // Read-only while it saves.
    await waitFor(() => expect(screen.getByTestId("manage-courses-edit-name")).toHaveAttribute("readonly"));
    fireEvent.click(screen.getByTestId("manage-courses-edit-cancel"));
    fireEvent.click(screen.getByTestId("manage-courses-edit-c-own"));
    fireEvent.change(screen.getByTestId("manage-courses-edit-code"), { target: { value: "PHIL 2" } });
    await act(async () => {
      finish({ course_id: "c-own", course_code: "PHIL 1", course_name: "Applied Ethics", credits: 4, custom: true });
    });
    await waitFor(() => expect(changed).toHaveBeenCalled());
    // The editor open now (another one) stays, with its draft.
    expect(screen.getByTestId("manage-courses-edit-code")).toHaveValue("PHIL 2");
  });

  it("after a save whose list refresh fails, the row and the next edit start from what was saved", async () => {
    const own = { ...enrolled("PHIL 1", "Fall 2025"), course_id: "c-own", course_name: "Ethics", custom: true, credits: 4 };
    vi.mocked(updateCustomCourse).mockResolvedValueOnce(
      { course_id: "c-own", course_code: "PHIL 1", course_name: "Applied Ethics", credits: 4, custom: true },
    );
    // onChanged resolves, but the list it would refresh keeps the old values.
    render(
      <ToastProvider>
        <ManageCoursesModal open userId="u1" courses={[own]} onClose={() => {}} onChanged={async () => {}} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByTestId("manage-courses-edit-c-own"));
    fireEvent.change(screen.getByTestId("manage-courses-edit-name"), { target: { value: "Applied Ethics" } });
    fireEvent.click(screen.getByTestId("manage-courses-edit-add"));
    await waitFor(() => expect(screen.queryByTestId("manage-courses-edit-name")).toBeNull());
    expect(screen.getByText(/Applied Ethics/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("manage-courses-edit-c-own"));
    expect(screen.getByTestId("manage-courses-edit-name")).toHaveValue("Applied Ethics");
    // Changing it back to the old name is a real change, so it is sent.
    fireEvent.change(screen.getByTestId("manage-courses-edit-name"), { target: { value: "Ethics" } });
    vi.mocked(updateCustomCourse).mockResolvedValueOnce(
      { course_id: "c-own", course_code: "PHIL 1", course_name: "Ethics", credits: 4, custom: true },
    );
    fireEvent.click(screen.getByTestId("manage-courses-edit-add"));
    await waitFor(() => expect(updateCustomCourse).toHaveBeenLastCalledWith("u1", "c-own", { course_name: "Ethics" }));
  });

  it("dropping a catalog course re-reads whether the student's school is listed", async () => {
    vi.mocked(deleteCourse).mockResolvedValue({ deleted: true });
    renderModal([enrolled("CS-112", "Fall 2025")]);
    await waitFor(() => expect(fetchPublicProfile).toHaveBeenCalledTimes(1));
    const remove = screen.getByTitle("Remove course");
    fireEvent.click(remove);
    fireEvent.click(screen.getByTitle("Click again to confirm"));
    await waitFor(() => expect(fetchPublicProfile).toHaveBeenCalledTimes(2));
  });

  it("a typed course the crisis screen flagged shows the card and is never added", async () => {
    vi.mocked(addCustomCourse).mockResolvedValueOnce(
      { reply: "the card as text", crisis_support: crisisFixture, course_id: null, already_existed: false } as never,
    );
    const changed = vi.fn();
    render(
      <ToastProvider>
        <ManageCoursesModal open userId="u1" courses={[]} onClose={() => {}} onChanged={changed} />
      </ToastProvider>,
    );
    fireEvent.change(screen.getByTestId("manage-courses-custom-name"), { target: { value: "Something typed" } });
    fireEvent.click(screen.getByTestId("manage-courses-custom-add"));
    const card = await screen.findByText(crisisFixture.title);
    expect(card).toBeInTheDocument();
    expect(screen.queryByText(/^Added /)).toBeNull();
    expect(changed).not.toHaveBeenCalled();
    // The fields keep what was typed.
    expect(screen.getByTestId("manage-courses-custom-name")).toHaveValue("Something typed");
  });

  it("an edit the crisis screen flagged shows the card and leaves the editor open as typed", async () => {
    const own = { ...enrolled("PHIL 1", "Fall 2025"), course_id: "c-own", course_name: "Ethics", custom: true };
    vi.mocked(updateCustomCourse).mockResolvedValueOnce(
      { reply: "the card as text", crisis_support: crisisFixture, course_id: null } as never,
    );
    const changed = vi.fn();
    render(
      <ToastProvider>
        <ManageCoursesModal open userId="u1" courses={[own]} onClose={() => {}} onChanged={changed} />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByTestId("manage-courses-edit-c-own"));
    fireEvent.change(screen.getByTestId("manage-courses-edit-description"), { target: { value: "Something typed" } });
    fireEvent.click(screen.getByTestId("manage-courses-edit-add"));
    expect(await screen.findByText(crisisFixture.title)).toBeInTheDocument();
    expect(screen.getByTestId("manage-courses-edit-description")).toHaveValue("Something typed");
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Saved /)).toBeNull();
  });

  it("marks a course the student made as private", () => {
    renderModal([{ ...enrolled("", "Fall 2025"), course_name: "Writing Seminar", custom: true }]);
    expect(screen.getByText(/Private to you/)).toBeInTheDocument();
  });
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

describe("ManageCoursesModal term rollover", () => {
  // Far past / far future dates: the real clock never decides these tests.
  const ENDED = { id: "t-old", term: "Fall", year: 2019, label: "Fall 2019", start_date: "2019-08-26", end_date: "2020-01-05", sort_key: 20193 };
  const RUNNING = { id: "t-now", term: "Spring", year: 2020, label: "Spring 2020", start_date: "2020-01-13", end_date: "2099-05-17", sort_key: 20201 };
  const UPCOMING = { id: "t-next", term: "Fall", year: 2099, label: "Fall 2099", start_date: "2099-08-24", end_date: "2100-01-03", sort_key: 20993 };
  const TERMS: SemestersResponse = {
    semesters: [UPCOMING, RUNNING, ENDED],
    current_term_id: "t-now",
    enroll_term_id: "t-now",
  };
  const held = [enrolled("CS101", "Fall 2019")];
  const addLine = () => screen.findByTestId("manage-courses-add-term");

  beforeEach(() => {
    vi.mocked(getSemesters).mockResolvedValue(TERMS);
    // The #769 test above leaves its own search implementation behind.
    vi.mocked(onboardingCoursesSearch).mockImplementation(async () => ({
      courses: [{ id: "c-bio", course_code: "BIO-101", course_name: "Biology" }],
    }));
    mockedAddCourse.mockResolvedValue({ course_id: "c-bio", already_existed: false });
  });

  it("offers a tab for every term still open, newest first, beside the held ones", async () => {
    renderModal(held);
    await addLine();

    const labels = screen
      .getAllByRole("button", { pressed: false })
      .map((b) => b.textContent)
      .filter((t) => /\d{4}$/.test(t ?? ""));
    expect(labels).toEqual(["Fall 2099", "Spring 2020", "Fall 2019"]);
    expect(vi.mocked(getSemesters)).toHaveBeenCalledTimes(1);
  });

  it("from All semesters, adds into the enroll term and says so", async () => {
    renderModal(held);
    expect(await addLine()).toHaveTextContent("Adding to Spring 2020");

    fireEvent.click(await findAddButton());
    await waitFor(() =>
      expect(mockedAddCourse).toHaveBeenCalledWith("u1", "c-bio", expect.any(String), undefined, "Spring 2020"),
    );
  });

  it("from an ended term's tab, adds into the enroll term, not the ended one", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2019");
    window.localStorage.setItem("sapling_active_semester_epoch", "t-now");
    renderModal(held);
    await waitFor(async () => expect(await addLine()).toHaveTextContent("Adding to Spring 2020"));
    expect(tab("Fall 2019")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(await findAddButton());
    await waitFor(() =>
      expect(mockedAddCourse).toHaveBeenCalledWith("u1", "c-bio", expect.any(String), undefined, "Spring 2020"),
    );
  });

  it("from an upcoming term's tab, pre-enrolls into that term", async () => {
    renderModal(held);
    await addLine();
    fireEvent.click(tab("Fall 2099"));
    expect(await addLine()).toHaveTextContent("Adding to Fall 2099");

    fireEvent.click(await findAddButton());
    await waitFor(() =>
      expect(mockedAddCourse).toHaveBeenCalledWith("u1", "c-bio", expect.any(String), undefined, "Fall 2099"),
    );
  });

  it("a student with no courses still gets the open terms' tabs", async () => {
    renderModal([]);
    await addLine();
    expect(tab("Spring 2020")).toBeInTheDocument();
    expect(screen.queryByText(/No semesters yet/)).toBeNull();
  });

  it("without a term list it behaves as before: held tabs, the viewed tab or no term", async () => {
    vi.mocked(getSemesters).mockRejectedValue(new Error("down"));
    renderModal(held);

    fireEvent.click(await findAddButton());
    await waitFor(() =>
      expect(mockedAddCourse).toHaveBeenCalledWith("u1", "c-bio", expect.any(String), undefined, undefined),
    );
    expect(screen.queryByTestId("manage-courses-add-term")).toBeNull();
    expect(screen.queryByRole("button", { name: "Spring 2020" })).toBeNull();

    fireEvent.click(tab("Fall 2019"));
    expect(await addLine()).toHaveTextContent("Adding to Fall 2019");
  });
});
