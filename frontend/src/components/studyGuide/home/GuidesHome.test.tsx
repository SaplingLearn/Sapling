// @vitest-environment jsdom
/**
 * The Study guides page (/study/guide): the Study shell's header, the green
 * block's offer, "Your guides" and "Other courses", the toolbar (search,
 * sort, Saved), the states that stand in for the lists, the entry params and
 * the ways into the New study guide dialog.
 *
 * A card's own content is pinned in GuideCard.test.tsx and the dialog in
 * NewGuideModal.test.tsx; the pure rules are in guidesModel.test.ts and
 * guideOfferModel.test.ts.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.hoisted(() => vi.fn());
const flags = vi.hoisted(() => ({ value: {} as Record<string, string> }));
// The page reads its params on arrival; `arriveAt` sets them.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/study/guide",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags: flags.value, ready: true }),
  useFlag: (key: string) => flags.value[key] ?? "off",
}));
vi.mock("@/components/DocumentUploadModal", () => ({ DocumentUploadModal: () => null }));
vi.mock("@/lib/api", () => ({
  getCourses: vi.fn(),
  getAllAssignments: vi.fn(),
  getGraph: vi.fn(),
  getFlashcards: vi.fn(),
  saveAssignments: vi.fn(),
  updateAssignment: vi.fn(),
  deleteAssignment: vi.fn(),
}));
vi.mock("@/lib/studyApi", () => ({ getStudyDaily: vi.fn(), setStudyDailyGoal: vi.fn(), getStudyNext: vi.fn() }));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: vi.fn(), refreshTopicChecklist: vi.fn() }));
vi.mock("@/lib/studyGuide/api", () => ({
  listGuides: vi.fn(),
  getGuideOptions: vi.fn(),
  planGuide: vi.fn(),
  createGuide: vi.fn(),
}));

import * as api from "@/lib/api";
import { clearReadCache } from "@/lib/readCache";
import { getStudyDaily } from "@/lib/studyApi";
import { getTopicChecklist } from "@/lib/topicChecklistApi";
import type { GuideCard } from "@/lib/studyGuide/types";
import { ACTIVE_SEMESTER_STORAGE_KEY } from "@/lib/useActiveSemester";

import { ToastProvider } from "../../ToastProvider";
import { GuidesHome } from "./GuidesHome";
import { NOW, OPTIONS, deferred, guide, mocks, resetMocks } from "./testKit";

/** CS101 (c1) has "a" and "c", MA225 (c2) has "b". */
const THREE = [
  guide({ id: "a", title: "Loops and recursion", generated_at: "2026-11-10T12:00:00Z" }),
  guide({ id: "b", title: "Limits", course_id: "c2", course_name: "Calculus", course_code: "MA225", scope_label: "Whole course", scope_kind: "course", generated_at: "2026-11-11T12:00:00Z" }),
  guide({ id: "c", title: "Arrays", scope_label: "Lab 5", scope_kind: "assignment", generated_at: "2026-11-09T12:00:00Z" }),
];

const node = (id: string, concept_name: string, mastery_tier: string, mastery_score: number) =>
  ({ id, course_id: "c1", concept_name, mastery_tier, mastery_score });
const exam = (id: string, title: string, due_date: string, assignment_type = "exam") =>
  ({ id, user_id: "u1", course_id: "c1", title, due_date, assignment_type });

/** CS101's two exams: Midterm 2 has guide "a"; Final Exam has none. */
const EXAMS = [exam("e1", "Midterm 2", "2026-11-21"), exam("e2", "Final Exam", "2026-12-15"), exam("h1", "Lab 5", "2026-11-14", "homework")];

/** The card ids in a grid, in order. */
const idsIn = (testId: string) => {
  const grid = screen.queryByTestId(testId);
  return grid ? within(grid).queryAllByRole("link").map(card => card.getAttribute("data-testid")?.replace("guides-card-", "")) : [];
};
const cardIds = () => idsIn("guides-grid");
const otherIds = () => idsIn("guides-grid-other");

/** The URL the page is opened at. */
const arriveAt = (url: string) => window.history.replaceState(null, "", url);

const renderPage = () => render(<ToastProvider><GuidesHome now={NOW} /></ToastProvider>);

async function page(guides: GuideCard[] = THREE) {
  mocks.list.mockResolvedValue({ guides });
  renderPage();
  await screen.findByTestId("guides-grid");
  return userEvent.setup();
}

/** The New study guide dialog's chosen scope tile, as text. */
const chosenScope = () => within(screen.getByTestId("guide-new-scope")).getByRole("radio", { checked: true }).textContent;

beforeEach(() => {
  resetMocks();
  clearReadCache();
  push.mockReset();
  flags.value = {};
  arriveAt("/study/guide");
  mocks.options.mockResolvedValue({
    ...OPTIONS,
    scopes: [...OPTIONS.scopes, { kind: "exam", id: "e2", title: "Final Exam", due_date: "2026-12-15", suggested_material_ids: ["d3"] }],
  });
  vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: EXAMS } as never);
  vi.mocked(api.getGraph).mockResolvedValue({
    nodes: [
      node("var", "Variables", "mastered", 0.96),
      node("loop", "Loops", "learning", 0.6),
      node("rec", "Recursion", "struggling", 0.3),
      node("arr", "Arrays", "unexplored", 0),
      node("tree", "Trees", "unexplored", 0),
    ],
    edges: [],
  } as never);
  vi.mocked(api.getFlashcards).mockResolvedValue({ flashcards: [] } as never);
  vi.mocked(getStudyDaily).mockResolvedValue({ goal_minutes: 30, today: "2026-11-12", days: [] } as never);
  // The outline puts Recursion and Loops on the Final.
  vi.mocked(getTopicChecklist).mockResolvedValue({ topics: [], needs_refresh: false, assessment_concepts: { e2: ["rec", "loop"] } } as never);
});
afterEach(() => {
  cleanup();
  window.localStorage.removeItem(ACTIVE_SEMESTER_STORAGE_KEY);
});

describe("the page", () => {
  it("is Study guides in the Study shell: the sidebar, the way back to Study for the course, and the course's count", async () => {
    await page();
    expect(screen.getByRole("heading", { level: 1, name: "Study" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Study guides" })).toBeTruthy();
    expect(screen.getByTestId("study-list-back")).toHaveAttribute("href", "/study?course=c1");
    expect(screen.getByTestId("study-list-meta")).toHaveTextContent("CS101 · 2 guides");
  });

  it("lists the course's guides under Your guides and the rest under Other courses, each a link to its reader", async () => {
    await page();
    expect(mocks.list).toHaveBeenCalledWith("u1");
    expect(screen.getByRole("heading", { level: 3, name: "Your guides" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Other courses" })).toBeTruthy();
    expect(cardIds()).toEqual(["a", "c"]);
    expect(otherIds()).toEqual(["b"]);
    expect(screen.getByTestId("guides-card-b")).toHaveAttribute("href", "/study/guide/b");
    expect(screen.getByRole("heading", { level: 4, name: "Loops and recursion" })).toBeTruthy();
  });

  it("ends Your guides with the New study guide tile, and leaves out Other courses when there are none", async () => {
    await page([THREE[0]]);
    const tile = screen.getByTestId("guides-new");
    expect(tile.tagName).toBe("BUTTON");
    expect(tile).toHaveTextContent("New study guide");
    expect(tile).toHaveTextContent("For an exam, an assignment or the whole course");
    expect(screen.getByTestId("guides-grid").lastElementChild).toContainElement(tile);
    expect(screen.queryByTestId("guides-others")).toBeNull();
  });

  it("is on the course ?course= names, with its own guides first", async () => {
    arriveAt("/study/guide?course=c2");
    await page();
    expect(screen.getByTestId("study-list-meta")).toHaveTextContent("MA225 · 1 guide");
    expect(cardIds()).toEqual(["b"]);
    expect(otherIds()).toEqual(["a", "c"]);
  });

  it("has no sidebar while hide_study is on, so its title is the page's h1", async () => {
    flags.value = { hide_study: "on" };
    await page();
    expect(screen.getByRole("heading", { level: 1, name: "Study guides" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Study" })).toBeNull();
  });
});

describe("the green block", () => {
  const block = () => screen.getByTestId("guides-next");

  it("offers a guide for the next exam that has none, starting with its weakest concepts", async () => {
    await page();
    await waitFor(() => expect(block()).toHaveTextContent("Final Exam has no guide"));
    expect(block()).toHaveTextContent("Next guide · for your next exam");
    expect(block()).toHaveTextContent("Exam on Tue, Dec 15. A guide gives the most room to the concepts you are weakest on.");
    // The outline links Recursion and Loops to the Final: those, weakest first.
    await waitFor(() => expect(within(block()).getAllByRole("listitem").map(li => li.getAttribute("data-testid"))).toEqual([
      "guides-next-concept-rec", "guides-next-concept-loop",
    ]));
    expect(screen.getByTestId("guides-next-concept-rec")).toHaveTextContent("Recursion");
    expect(screen.getByTestId("guides-next-concept-rec")).toHaveTextContent("30%");
    expect(within(block()).getByRole("list", { name: "It would start with" })).toBeTruthy();
    expect(screen.queryByTestId("guides-next-rest")).toBeNull();
  });

  it("Make a guide opens the dialog on that exam", async () => {
    const user = await page();
    await user.click(await screen.findByTestId("guides-next-make"));
    await screen.findByTestId("guide-new-materials-count");
    expect(screen.getByTestId("guide-new-class")).toHaveTextContent("CS101");
    expect(chosenScope()).toContain("Final Exam");
  });

  it("Choose what it covers opens the dialog on the course, with the dialog's own first choice", async () => {
    const user = await page();
    await user.click(await screen.findByTestId("guides-next-choose"));
    await screen.findByTestId("guide-new-materials-count");
    expect(screen.getByTestId("guide-new-class")).toHaveTextContent("CS101");
    expect(chosenScope()).toContain("Whole course");
  });

  it("offers the whole course once every exam ahead has a guide, from the course's weakest concepts", async () => {
    const final = guide({ id: "f", title: "Final prep", scope_label: "Final Exam" });
    const user = await page([...THREE, final]);
    await waitFor(() => expect(block()).toHaveTextContent("A guide for all of CS101"));
    expect(block()).toHaveTextContent("Next guide · for the whole course");
    expect(block()).toHaveTextContent("Every exam ahead has a guide.");
    await waitFor(() => expect(screen.getByTestId("guides-next-concept-arr")).toBeTruthy());
    expect(within(block()).getAllByRole("listitem").map(li => li.textContent)).toEqual([
      "RecursionStruggling · 30%", "LoopsLearning · 60%", "ArraysNot Started",
    ]);
    expect(screen.getByTestId("guides-next-rest")).toHaveTextContent("+2 more concepts, 1 not studied yet");

    await user.click(screen.getByTestId("guides-next-make"));
    await screen.findByTestId("guide-new-materials-count");
    expect(chosenScope()).toContain("Whole course");
  });

  it("offers the whole course when there is no exam ahead", async () => {
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [exam("old", "Midterm 1", "2026-10-01")] } as never);
    await page();
    await waitFor(() => expect(block()).toHaveTextContent("A guide for all of CS101"));
    expect(block()).toHaveTextContent("No exam dates yet.");
  });
});

describe("the toolbar", () => {
  it("is search (its sort inside) and Saved, on Your guides", async () => {
    await page();
    const toolbar = screen.getByTestId("guides-saved-only").parentElement as HTMLElement;
    const controls = [...toolbar.querySelectorAll("input, button")].map(control => control.getAttribute("data-testid"));
    expect(controls).toEqual(["guides-search", "guides-sort", "guides-saved-only"]);
    expect(within(screen.getByTestId("guides-yours")).getByTestId("guides-search")).toHaveAttribute("placeholder", "Search your guides");
  });
});

describe("the cards' classes", () => {
  /** The dot before a card's class code. */
  const dot = (id: string, code: string) =>
    within(screen.getByTestId(`guides-card-${id}`)).getByText(code).previousElementSibling as HTMLElement;

  it("gives each card its class's colour from the student's courses, muted for a class with none", async () => {
    await page();
    await waitFor(() => expect(dot("a", "CS101").style.background).toBe("rgb(40, 104, 176)"));
    expect(dot("c", "CS101").style.background).toBe("rgb(40, 104, 176)");
    expect(dot("b", "MA225").style.background).toBe("var(--text-muted)");
  });

  it("colours a guide from another term's class too, and lists every guide when the term has no course", async () => {
    // The fixtures' classes are Fall 2026: the picked term has none of them.
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Spring 2027");
    await page();
    await waitFor(() => expect(dot("a", "CS101").style.background).toBe("rgb(40, 104, 176)"));
    expect(cardIds()).toEqual(["b", "a", "c"]);
    expect(screen.queryByTestId("guides-next")).toBeNull();
  });
});

describe("search", () => {
  it("filters both lists by title, class name or code and scope label", async () => {
    const user = await page();
    const search = screen.getByTestId("guides-search");
    await user.type(search, "recurs");
    expect(cardIds()).toEqual(["a"]);
    expect(otherIds()).toEqual([]);
    await user.clear(search);
    await user.type(search, "calculus");
    expect(cardIds()).toEqual([]);
    expect(otherIds()).toEqual(["b"]);
    await user.clear(search);
    await user.type(search, "ma225");
    expect(otherIds()).toEqual(["b"]);
    await user.clear(search);
    await user.type(search, "lab 5");
    expect(cardIds()).toEqual(["c"]);
  });

  it("says so when no guide matches, and Escape brings the lists back", async () => {
    const user = await page();
    await user.type(screen.getByTestId("guides-search"), "chemistry");
    expect(screen.getByTestId("guides-no-match")).toHaveTextContent("No guide matches “chemistry”.");
    expect(screen.queryByTestId("guides-grid")).toBeNull();
    expect(screen.queryByTestId("guides-grid-other")).toBeNull();
    expect(screen.queryByTestId("guides-empty")).toBeNull();
    await user.keyboard("{Escape}");
    expect(cardIds()).toEqual(["a", "c"]);
    expect(otherIds()).toEqual(["b"]);
  });
});

describe("Saved", () => {
  /** Only "b" (another course's) is saved to the Library. */
  const ONE_SAVED = THREE.map(g => (g.id === "b" ? { ...g, saved_at: "2026-11-11T13:00:00Z" } : g));
  const toggle = () => screen.getByTestId("guides-saved-only");

  it("is off on arrival; on, it keeps only the saved guides, and the URL follows it", async () => {
    const user = await page(ONE_SAVED);
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    expect(toggle()).toHaveTextContent("Saved");

    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(cardIds()).toEqual([]);
    expect(otherIds()).toEqual(["b"]);
    expect(screen.getByRole("list", { name: "Your saved study guides" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Your saved study guides in other courses" })).toBeTruthy();
    expect(window.location.search).toBe("?saved=1");

    await user.click(toggle());
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    expect(cardIds()).toEqual(["a", "c"]);
    expect(window.location.search).toBe("");
  });

  it("is on when the page is opened at ?saved=1, where the reader's Saved to Library leads", async () => {
    arriveAt("/study/guide?saved=1");
    await page(ONE_SAVED);
    expect(toggle()).toHaveAttribute("aria-pressed", "true");
    expect(otherIds()).toEqual(["b"]);
    expect(cardIds()).toEqual([]);
  });

  it("says how to save a guide when none is, and Show all guides turns it off", async () => {
    arriveAt("/study/guide?saved=1");
    mocks.list.mockResolvedValue({ guides: THREE });
    renderPage();
    const none = await screen.findByTestId("guides-none-saved");
    expect(none).toHaveTextContent("No guide is saved to your Library yet.");
    expect(screen.queryByTestId("guides-grid")).toBeNull();
    // Not the first-guide invitation: the student has guides.
    expect(screen.queryByTestId("guides-empty")).toBeNull();

    await userEvent.setup().click(screen.getByTestId("guides-none-saved-show-all"));
    expect(toggle()).toHaveAttribute("aria-pressed", "false");
    expect(cardIds()).toEqual(["a", "c"]);
    expect(window.location.search).toBe("");
  });

  it("searches the saved guides only, and says so when none matches", async () => {
    arriveAt("/study/guide?saved=1");
    const user = await page(ONE_SAVED);
    await user.type(screen.getByTestId("guides-search"), "arrays");
    expect(screen.getByTestId("guides-no-match")).toHaveTextContent("No saved guide matches “arrays”.");
    await user.click(toggle());
    expect(cardIds()).toEqual(["c"]);
  });
});

describe("sort", () => {
  /** Three CS101 guides, and two in other courses. */
  const FIVE = [
    ...THREE,
    guide({ id: "d", title: "Graphs", generated_at: "2026-11-11T12:00:00Z" }),
    guide({ id: "e", title: "Waves", course_id: "c3", course_name: "Physics", course_code: "PY211", generated_at: "2026-11-12T08:00:00Z" }),
  ];

  it("shows only the current choice on its button", async () => {
    const user = await page();
    const sort = screen.getByTestId("guides-sort");
    expect(sort).toHaveTextContent(/^SortMost recent$/);
    expect(screen.queryByRole("menu")).toBeNull();
    await user.click(sort);
    const items = within(screen.getByRole("menu")).getAllByRole("menuitemradio");
    expect(items.map(item => item.textContent?.trim())).toEqual(["Most recent", "Oldest", "Class"]);
    expect(items.map(item => item.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
  });

  it("reorders both lists and closes the menu on a pick", async () => {
    const user = await page(FIVE);
    expect(cardIds()).toEqual(["d", "a", "c"]);
    expect(otherIds()).toEqual(["e", "b"]);

    await user.click(screen.getByTestId("guides-sort"));
    await user.click(screen.getByTestId("guides-sort-oldest"));
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByTestId("guides-sort")).toHaveTextContent(/^SortOldest$/);
    expect(cardIds()).toEqual(["c", "a", "d"]);
    expect(otherIds()).toEqual(["b", "e"]);

    await user.click(screen.getByTestId("guides-sort"));
    await user.click(screen.getByTestId("guides-sort-class"));
    expect(screen.getByTestId("guides-sort")).toHaveTextContent(/^SortClass$/);
    // MA225 before PY211; newest first inside a class.
    expect(otherIds()).toEqual(["b", "e"]);
    expect(cardIds()).toEqual(["d", "a", "c"]);
  });

  it("closes on Escape, with focus back on the button", async () => {
    const user = await page();
    await user.click(screen.getByTestId("guides-sort"));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByTestId("guides-sort")).toHaveFocus();
  });
});

describe("states", () => {
  it("shows skeleton cards while the list loads", async () => {
    const pending = deferred<{ guides: never[] }>();
    mocks.list.mockReturnValue(pending.promise);
    renderPage();
    expect(await screen.findByTestId("guides-loading")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByTestId("guides-grid")).toBeNull();
    expect(screen.queryByTestId("guides-empty")).toBeNull();
    expect(screen.queryByTestId("guides-next")).toBeNull();
    pending.resolve({ guides: [] });
    await screen.findByTestId("guides-empty");
    expect(screen.queryByTestId("guides-loading")).toBeNull();
  });

  it("invites the first guide when there is none, and opens the dialog from there", async () => {
    mocks.list.mockResolvedValue({ guides: [] });
    renderPage();
    const empty = await screen.findByTestId("guides-empty");
    expect(within(empty).getByRole("heading", { name: "No study guides yet" })).toBeTruthy();
    expect(screen.queryByTestId("guides-search")).toBeNull();
    expect(screen.getByTestId("study-list-meta")).toHaveTextContent("CS101 · 0 guides");
    expect(screen.queryByTestId("guide-new-dialog")).toBeNull();
    await userEvent.setup().click(screen.getByTestId("guides-empty-new"));
    expect(await screen.findByTestId("guide-new-dialog")).toBeTruthy();
  });

  it("a failed load is an error with Retry, not an empty page", async () => {
    mocks.list.mockRejectedValueOnce(new Error("500"));
    renderPage();
    expect(await screen.findByTestId("guides-load-error")).toHaveAttribute("role", "alert");
    expect(screen.queryByTestId("guides-empty")).toBeNull();
    expect(screen.queryByTestId("guides-next")).toBeNull();

    mocks.list.mockResolvedValue({ guides: THREE });
    await userEvent.setup().click(screen.getByTestId("guides-load-retry"));
    await screen.findByTestId("guides-grid");
    expect(screen.queryByTestId("guides-load-error")).toBeNull();
    expect(mocks.list).toHaveBeenCalledTimes(2);
  });
});

describe("the New study guide dialog", () => {
  it("opens from the tile on the page's course, and Cancel closes it", async () => {
    arriveAt("/study/guide?course=c2");
    const user = await page();
    expect(screen.queryByTestId("guide-new-dialog")).toBeNull();
    await user.click(screen.getByTestId("guides-new"));
    expect(await screen.findByRole("dialog", { name: "New study guide" })).toBeTruthy();
    await screen.findByTestId("guide-new-materials-count");
    expect(screen.getByTestId("guide-new-class")).toHaveTextContent("MA225");
    await user.click(screen.getByTestId("guide-new-cancel"));
    expect(screen.queryByTestId("guide-new-dialog")).toBeNull();
  });

  it("opens at once at ?course=&assignment=, and closing it drops the assignment but keeps the course", async () => {
    arriveAt("/study/guide?course=c1&assignment=e1&semester=Fall+2026");
    const user = await page();
    await screen.findByTestId("guide-new-materials-count");
    expect(chosenScope()).toContain("Midterm 2");
    expect(mocks.options).toHaveBeenCalledWith("u1", "c1", "Fall 2026");
    await user.click(screen.getByTestId("guide-new-cancel"));
    expect(screen.queryByTestId("guide-new-dialog")).toBeNull();
    expect(window.location.search).toBe("?course=c1");
  });

  it("Generate guide creates the guide and goes to its reader", async () => {
    const user = await page();
    await user.click(screen.getByTestId("guides-new"));
    await screen.findByTestId("guide-new-material-d1");
    await user.click(screen.getByTestId("guide-new-generate"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/study/guide/g-new"));
    expect(mocks.create).toHaveBeenCalledWith("u1", expect.objectContaining({ course_id: "c1", material_ids: ["d1", "d2", "d3"] }));
  });

  it("offers the guide the chosen exam already has, and Continue it opens it where the student left off", async () => {
    const user = await page();
    await user.click(screen.getByTestId("guides-new"));
    await screen.findByTestId("guide-new-material-d1");
    await user.click(screen.getByTestId("guide-new-scope-option-exam:e1"));
    expect(screen.getByTestId("guide-new-existing")).toHaveTextContent("You have a Midterm 2 guide, at section 1 of 3.");
    await user.click(screen.getByTestId("guide-new-existing-continue"));
    expect(push).toHaveBeenCalledWith("/study/guide/a?at=next");
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("lists a guide whose create finished after the dialog was closed, and stays on the page", async () => {
    const created = deferred<{ id: string }>();
    mocks.create.mockReturnValue(created.promise);
    const user = await page();
    await user.click(screen.getByTestId("guides-new"));
    await screen.findByTestId("guide-new-material-d1");
    await user.click(screen.getByTestId("guide-new-generate"));
    await user.click(screen.getByTestId("guide-new-cancel"));
    expect(screen.queryByTestId("guide-new-dialog")).toBeNull();

    mocks.list.mockResolvedValue({ guides: [...THREE, guide({ id: "g-new", title: "Trees", generated_at: null, status: "generating" })] });
    created.resolve({ id: "g-new" });
    expect(await screen.findByTestId("guides-card-g-new")).toBeTruthy();
    expect(mocks.list).toHaveBeenCalledTimes(2);
    expect(push).not.toHaveBeenCalled();
  });

  it("says the classes could not be loaded, not that there are none, and Try again reads them", async () => {
    mocks.courses.mockRejectedValueOnce(new Error("500"));
    const user = await page();
    await user.click(screen.getByTestId("guides-new"));
    expect(await screen.findByText(/Couldn't load your classes/)).toHaveAttribute("role", "alert");
    expect(screen.queryByText("Add a class first to make a guide.")).toBeNull();
    expect(screen.getByTestId("guide-new-generate")).toBeDisabled();

    await user.click(screen.getByTestId("guide-new-class-retry"));
    await screen.findByTestId("guide-new-material-d1");
    expect(screen.getByTestId("guide-new-class")).toHaveTextContent("CS101");
    expect(screen.queryByTestId("guide-new-class-retry")).toBeNull();
    expect(screen.getByTestId("guide-new-generate")).toBeEnabled();
    expect(mocks.courses).toHaveBeenCalledTimes(2);
  });
});
