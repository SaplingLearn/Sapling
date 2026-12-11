// @vitest-environment jsdom
/**
 * The calendar against its design boards,
 * `./__fixtures__/*.design.html`, kept verbatim from the Claude Design canvas
 * (words and structure, not pixels): the Agenda, Month, Week and Semester
 * views, the course filter, an item opened in its panel (edit, add, delete)
 * and the empty state. "Today" is Wed, Mar 11 2026, the boards' day.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { flags, api } = vi.hoisted(() => ({
  flags: {} as Record<string, string>,
  api: {
    updateAssignment: vi.fn(), saveAssignments: vi.fn(), deleteAssignment: vi.fn(), exportToGoogleCalendar: vi.fn(),
    getGraph: vi.fn(), getTopicChecklist: vi.fn(),
  },
}));
vi.mock("@/context/FlagsContext", () => ({ useFlag: (k: string) => flags[k] ?? "off", useFlagMap: () => ({ flags, ready: true }) }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  updateAssignment: (...a: unknown[]) => api.updateAssignment(...a),
  saveAssignments: (...a: unknown[]) => api.saveAssignments(...a),
  deleteAssignment: (...a: unknown[]) => api.deleteAssignment(...a),
  exportToGoogleCalendar: (...a: unknown[]) => api.exportToGoogleCalendar(...a),
  getGraph: (...a: unknown[]) => api.getGraph(...a),
}));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: (...a: unknown[]) => api.getTopicChecklist(...a) }));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));

import type { Assignment, EnrolledCourse } from "@/lib/api";
import { CALENDAR_COPY, CalendarV2, type CalendarV2Props } from "./CalendarV2";
import { VIEWS_COPY } from "./CalendarViews";
import { PANEL_COPY } from "./ItemPanel";
import { CARD_COPY } from "./ItemCard";
import { clearCoverageCache } from "./useCoverage";

const board = (name: string) => fs.readFileSync(path.join(__dirname, "__fixtures__", `${name}.design.html`), "utf8").replace(/&#39;|&rsquo;|’/g, "'");
const NOW = new Date(2026, 2, 11, 12);
const COURSES = [
  { course_id: "cs", course_code: "CS 112", course_name: "Data Structures", color: "#3a6ea5" },
  { course_id: "ma", course_code: "MA 123", course_name: "Calculus", color: "#b5602a" },
] as EnrolledCourse[];
const a = (id: string, title: string, due: string, course_id: string, assignment_type = "homework") =>
  ({ id, user_id: "u1", title, due_date: due, course_id, assignment_type, notes: "" } as Assignment);
const ASSIGNMENTS = [
  a("mid1", "Midterm Exam", "2026-03-02", "cs", "exam"),
  a("hw7", "HW 7", "2026-03-12", "cs"),
  a("q4", "Quiz 4", "2026-03-13", "ma", "quiz"),
  a("mid2", "Midterm 2", "2026-03-20", "cs", "exam"),
  a("mid3", "Midterm", "2026-03-30", "ma", "exam"),
  a("prop", "Project proposal", "2026-03-31", "cs"),
  a("prac", "Lab practical", "2026-04-01", "ma", "exam"),
];

function renderCalendar(over: Partial<CalendarV2Props> = {}) {
  const props: CalendarV2Props = {
    assignments: ASSIGNMENTS, courses: COURSES, now: NOW, googleConnected: false, importingGoogle: false, disconnectArmed: false,
    onImportSyllabus: vi.fn(), onConnectGoogle: vi.fn(), onSyncGoogle: vi.fn(), onViewGoogleEvents: vi.fn(),
    onDisconnectGoogle: vi.fn(), onExportCsv: vi.fn(), onReload: vi.fn(), ...over,
  };
  render(<CalendarV2 {...props} />);
  return props;
}

beforeEach(() => {
  api.updateAssignment.mockResolvedValue({ updated: true });
  api.saveAssignments.mockResolvedValue({ saved_count: 1 });
  api.deleteAssignment.mockResolvedValue({ deleted: true });
  api.exportToGoogleCalendar.mockResolvedValue({ exported_count: 1, skipped_count: 0 });
  // CS 112's outline links Midterm 2 to three concepts; the graph has their mastery.
  api.getGraph.mockResolvedValue({ nodes: [
    { id: "n1", concept_name: "Hash tables", mastery_tier: "mastered", course_id: "cs" },
    { id: "n2", concept_name: "Heaps", mastery_tier: "struggling", course_id: "cs" },
    { id: "n3", concept_name: "Tries", mastery_tier: "learning", course_id: "cs" },
  ], edges: [], stats: {} });
  api.getTopicChecklist.mockImplementation(async (_u: string, cid: string) => ({
    topics: [],
    assessment_concepts: cid === "cs" ? { mid2: ["n1", "n2", "n3"] } : {},
  }));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  clearCoverageCache();
  for (const k of Object.keys(flags)) delete flags[k];
});

describe("the boards", () => {
  it.each([
    ["agenda", [
      CALENDAR_COPY.allCourses, CALENDAR_COPY.importSyllabus,
      CALENDAR_COPY.busiestText(3, 2), ...Object.values(CALENDAR_COPY.views)]],
    ["month", ["March 2026", CALENDAR_COPY.today, CALENDAR_COPY.prev.month, CALENDAR_COPY.next.month, CALENDAR_COPY.allCourses, VIEWS_COPY.exam]],
    ["semester", ["Mar 2 – Apr 26", CALENDAR_COPY.prev.semester, CALENDAR_COPY.next.semester, CALENDAR_COPY.busiest("Mar 30 – Apr 5"), VIEWS_COPY.thisWeek, VIEWS_COPY.busiest, VIEWS_COPY.course, "Nothing due"]],
    ["detail", [CARD_COPY.edit, CARD_COPY.google, CARD_COPY.delete]],
    ["empty", [CALENDAR_COPY.emptyTitle, CALENDAR_COPY.emptyText, CALENDAR_COPY.emptyImport, CALENDAR_COPY.emptyAdd, CALENDAR_COPY.emptyGoogle, ...CALENDAR_COPY.emptySteps.flat()]],
    ["phone", ["Tomorrow", "In 2 days", "This week", "Next week"]],
  ])("%s says what the app says", (name, copy) => {
    const html = board(name as string);
    for (const s of copy as string[]) expect(html, s).toContain(s);
  });
});

describe("Agenda (the default)", () => {
  it("lists what is ahead by week, soonest first, with countdowns; the past behind a button", () => {
    renderCalendar();
    expect(screen.getByTestId("calendar-v2").getAttribute("data-view")).toBe("agenda");
    const thisWeek = screen.getByTestId("calendar-group-calendar-this-h");
    expect(within(thisWeek).getAllByRole("listitem").map((li) => li.getAttribute("data-testid"))).toEqual(["calendar-item-hw7", "calendar-item-q4"]);
    expect(within(screen.getByTestId("calendar-item-hw7")).getByText("Tomorrow")).toBeTruthy();
    expect(screen.queryByTestId("calendar-item-mid1")).toBeNull();
    // the past comes last, folded under its own heading
    const sections = [...screen.getByTestId("calendar-agenda").querySelectorAll(":scope > section")].map((el) => el.getAttribute("data-testid"));
    expect(sections.at(-1)).toBe("calendar-group-calendar-earlier-h");
    const earlier = screen.getByTestId("calendar-earlier");
    expect(earlier.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(earlier);
    expect(earlier.getAttribute("aria-expanded")).toBe("true");
    expect(within(screen.getByTestId("calendar-group-calendar-earlier-h")).getByTestId("calendar-item-mid1")).toBeTruthy();
    expect(screen.getByTestId("calendar-busiest").textContent).toContain(CALENDAR_COPY.busiest("Mar 30 – Apr 5"));
    expect(screen.getByTestId("calendar-google-connect").textContent).toBe(CALENDAR_COPY.connectGoogle);
  });

  it("says on the list whether a date on show came from a syllabus (the deadlines tour's words follow it)", () => {
    renderCalendar();
    expect(screen.getByTestId("calendar-agenda").hasAttribute("data-syllabus")).toBe(false);
    cleanup();

    // One upcoming date from a syllabus is enough.
    const from = (source: string, x: Assignment) => ({ ...x, source }) as Assignment;
    renderCalendar({ assignments: ASSIGNMENTS.map((x) => (x.id === "q4" ? from("syllabus", x) : x)) });
    expect(screen.getByTestId("calendar-agenda").hasAttribute("data-syllabus")).toBe(true);
    cleanup();

    // A past one is folded away: it counts only once the student shows it.
    renderCalendar({ assignments: ASSIGNMENTS.map((x) => from(x.id === "mid1" ? "syllabus" : "manual", x)) });
    expect(screen.getByTestId("calendar-agenda").hasAttribute("data-syllabus")).toBe(false);
    fireEvent.click(screen.getByTestId("calendar-earlier"));
    expect(screen.getByTestId("calendar-agenda").hasAttribute("data-syllabus")).toBe(true);
  });

  it("an exam shows its readiness and Prepare opens its milestone in the Tutor", async () => {
    renderCalendar();
    const row = screen.getByTestId("calendar-item-mid2");
    await waitFor(() => expect(row.textContent).toMatch(/\d of 3 concepts ready/));
    expect(within(row).getByTestId("calendar-prepare-mid2").getAttribute("href")).toBe("/learn?course=cs&milestone=mid2");
    // the busiest week's exam is one click from its milestone
    expect(screen.getByTestId("calendar-busiest-prepare").getAttribute("href")).toBe("/learn?course=ma&milestone=mid3");
  });

  it("on the skill ladder (a graph that carries skill) an exam's card words its concepts on the ladder", async () => {
    api.getGraph.mockResolvedValue({ nodes: [
      { id: "n1", concept_name: "Hash tables", mastery_tier: "mastered", course_id: "cs", skill: 0.9 },
      { id: "n2", concept_name: "Heaps", mastery_tier: "struggling", course_id: "cs", skill: 0.2 },
      { id: "n3", concept_name: "Tries", mastery_tier: "learning", course_id: "cs", skill: 0.5 },
    ], edges: [], stats: {} });
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-month"));
    fireEvent.click(screen.getByTestId("calendar-pill-mid2"));
    const coverage = await screen.findByTestId("calendar-card-coverage");
    expect(coverage.textContent).toContain("1 proficient");
    expect(coverage.textContent).toContain("Proficient");
    expect(coverage.textContent).not.toMatch(/Mastered|mastered/);
  });

  it("an exam's card leads with Prepare in the Tutor; with the Tutor hidden there is none", async () => {
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-month"));
    fireEvent.click(screen.getByTestId("calendar-pill-mid2"));
    const card = await screen.findByTestId("calendar-popover");
    expect(within(card).getByTestId("calendar-card-prepare").getAttribute("href")).toBe("/learn?course=cs&milestone=mid2");
    cleanup();
    flags.hide_tutor = "on";
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-month"));
    fireEvent.click(screen.getByTestId("calendar-pill-mid2"));
    expect(within(await screen.findByTestId("calendar-popover")).queryByTestId("calendar-card-prepare")).toBeNull();
    expect(screen.queryByTestId("calendar-prepare-mid2")).toBeNull();
  });

  it("an assignment with no date is listed under No date yet, and Set a date opens its form", async () => {
    const undated = { ...a("read", "Reading response", "", "cs"), due_date: null } as unknown as Assignment;
    const props = renderCalendar({ assignments: [...ASSIGNMENTS, undated] });
    const section = screen.getByTestId("calendar-undated");
    expect(within(section).getByText("Reading response")).toBeTruthy();
    fireEvent.click(within(section).getByRole("button", { name: /Set a date for Reading response/ }));
    const panel = screen.getByTestId("calendar-panel");
    expect(within(panel).getByTestId("calendar-panel-form")).toBeTruthy();
    expect((within(panel).getByTestId("calendar-field-date") as HTMLInputElement).value).toBe("");
    await act(async () => { fireEvent.click(within(panel).getByTestId("calendar-panel-save")); });
    expect(within(panel).getByRole("alert").textContent).toBe(PANEL_COPY.needDate);
    fireEvent.change(within(panel).getByTestId("calendar-field-date"), { target: { value: "2026-03-25" } });
    await act(async () => { fireEvent.click(within(panel).getByTestId("calendar-panel-save")); });
    expect(api.updateAssignment).toHaveBeenCalledWith("read", "u1", expect.objectContaining({ due_date: "2026-03-25" }));
    expect(props.onReload).toHaveBeenCalled();
    expect(screen.queryByTestId("calendar-panel")).toBeNull();
  });

  it("a row shows its course as the colour alone, named for screen readers, with no hover tooltip", async () => {
    const user = userEvent.setup();
    renderCalendar();
    const row = screen.getByTestId("calendar-item-hw7");
    expect(row.textContent).not.toContain("CS 112");
    const swatch = within(row).getByRole("img", { name: "CS 112" });
    await user.hover(swatch);
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("the course filter also lists and hides a course that has only undated assignments", async () => {
    const user = userEvent.setup();
    const undated = { ...a("read", "Reading response", "", "ma"), due_date: null } as unknown as Assignment;
    renderCalendar({ assignments: [a("hw7", "HW 7", "2026-03-12", "cs"), undated] });
    expect(screen.getByTestId("calendar-undated")).toBeTruthy();
    await user.click(screen.getByTestId("calendar-courses"));
    await user.click(screen.getByTestId("calendar-course-ma"));
    expect(screen.queryByTestId("calendar-undated")).toBeNull();
  });

  it("a day picked in the mini month opens its week and focus moves to the week's heading", () => {
    renderCalendar();
    fireEvent.click(within(screen.getByTestId("calendar-mini")).getByRole("button", { name: /Fri Mar 13/ }));
    expect(screen.getByTestId("calendar-v2").getAttribute("data-view")).toBe("week");
    expect(document.activeElement).toBe(screen.getByTestId("calendar-period"));
  });

  it("only undated assignments: no empty state, the No date yet list instead", () => {
    const undated = { ...a("read", "Reading response", "", "cs"), due_date: null } as unknown as Assignment;
    renderCalendar({ assignments: [undated] });
    expect(screen.queryByTestId("calendar-empty")).toBeNull();
    expect(screen.getByTestId("calendar-undated")).toBeTruthy();
  });

  it("the course filter is one dropdown: untick a course to hide it, All courses brings it back, Escape closes it", async () => {
    const user = userEvent.setup();
    renderCalendar();
    const button = screen.getByTestId("calendar-courses");
    expect(button.textContent?.trim()).toBe(CALENDAR_COPY.allCourses);
    expect(screen.queryByTestId("calendar-courses-menu")).toBeNull();
    await user.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("menu")).toBe(screen.getByTestId("calendar-courses-menu"));
    const ma = screen.getByTestId("calendar-course-ma");
    expect(ma.getAttribute("role")).toBe("menuitemcheckbox");
    expect(ma.getAttribute("aria-checked")).toBe("true");
    await user.click(ma);
    // A tick keeps the list open, so several can be toggled in a row.
    expect(screen.getByTestId("calendar-courses-menu")).toBeTruthy();
    expect(screen.getByTestId("calendar-course-ma").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByTestId("calendar-course-all").getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByTestId("calendar-item-q4")).toBeNull();
    expect(button.textContent?.trim()).toBe("CS 112"); // one course left: its name
    await user.click(screen.getByTestId("calendar-course-all"));
    expect(screen.getByTestId("calendar-item-q4")).toBeTruthy();
    expect(button.textContent?.trim()).toBe(CALENDAR_COPY.allCourses);
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("calendar-courses-menu")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("the header's controls are one height: the view switch's", () => {
    renderCalendar();
    // 34px is the small Toggle's height (12px type, 5px padding, 3px track).
    for (const id of ["calendar-courses", "calendar-import-syllabus", "calendar-more"]) {
      expect(screen.getByTestId(id), id).toHaveTwStyle({ height: "34px" });
    }
  });

  it("no subtitle under the title", () => {
    renderCalendar();
    expect(screen.queryByText(/due this week/)).toBeNull();
  });

  // data-fill pins the Agenda to the screen's height so its list scrolls,
  // not the page (the CSS module and screens/Calendar key on it; jsdom
  // applies neither, so the attribute is what is checked here).
  it("the Agenda fills the screen and scrolls its own list; the other views and the empty state do not", () => {
    renderCalendar();
    expect(screen.getByTestId("calendar-v2").hasAttribute("data-fill")).toBe(true);
    fireEvent.click(within(screen.getByTestId("calendar-mini")).getByRole("button", { name: /Fri Mar 13/ }));
    expect(screen.getByTestId("calendar-v2").getAttribute("data-view")).toBe("week");
    expect(screen.getByTestId("calendar-v2").hasAttribute("data-fill")).toBe(false);
    cleanup();
    renderCalendar({ assignments: [] });
    expect(screen.getByTestId("calendar-empty")).toBeTruthy();
    expect(screen.getByTestId("calendar-v2").hasAttribute("data-fill")).toBe(false);
  });
});

describe("the Google Calendar status line", () => {
  const onGoogle = (x: Assignment) => ({ ...x, google_event_id: `g-${x.id}` }) as Assignment;

  it("not connected: only a link to connect", async () => {
    const user = userEvent.setup();
    const props = renderCalendar();
    expect(screen.queryByTestId("calendar-google-status")).toBeNull();
    await user.click(screen.getByTestId("calendar-google-connect"));
    expect(props.onConnectGoogle).toHaveBeenCalled();
  });

  it("connected: one line, how much is synced, no button (syncing is in More)", () => {
    renderCalendar({ googleConnected: true, assignments: [onGoogle(ASSIGNMENTS[0]), onGoogle(ASSIGNMENTS[1]), ...ASSIGNMENTS.slice(2)] });
    const line = screen.getByTestId("calendar-google-status");
    expect(line.textContent).toBe(`${CALENDAR_COPY.googleConnected}· ${CALENDAR_COPY.googleSomeOn(2, 7)}`);
    expect(within(line).queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("calendar-google-connect")).toBeNull();
  });

  it("connected, nothing or everything synced", () => {
    renderCalendar({ googleConnected: true });
    expect(screen.getByTestId("calendar-google-text").textContent).toBe(`· ${CALENDAR_COPY.googleNoneOn}`);
    cleanup();
    renderCalendar({ googleConnected: true, assignments: ASSIGNMENTS.map(onGoogle) });
    expect(screen.getByTestId("calendar-google-text").textContent).toBe(`· ${CALENDAR_COPY.googleAllOn}`);
  });
});

describe("Month, Week and Semester", () => {
  it("Month: today marked, the arrows move a month each way, a pill opens the item", () => {
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-month"));
    expect(screen.getByTestId("calendar-period").textContent).toBe("March 2026");
    // the month's name leads; the arrows and Today follow it
    const order = ["calendar-period", "calendar-today", "calendar-prev", "calendar-next"].map((id) => screen.getByTestId(id));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByTestId("calendar-day-2026-03-11").getAttribute("aria-current")).toBe("date");
    fireEvent.click(screen.getByTestId("calendar-prev"));
    expect(screen.getByTestId("calendar-period").textContent).toBe("February 2026");
    fireEvent.click(screen.getByTestId("calendar-next"));
    fireEvent.click(screen.getByTestId("calendar-next"));
    expect(screen.getByTestId("calendar-period").textContent).toBe("April 2026");
    fireEvent.click(screen.getByRole("button", { name: CALENDAR_COPY.today }));
    fireEvent.click(screen.getByTestId("calendar-pill-q4"));
    expect(screen.getByTestId("calendar-popover")).toBeTruthy();
  });

  it("Week: the seven days of this week", () => {
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-week"));
    expect(screen.getByTestId("calendar-period").textContent).toBe("Mar 9 – 15");
    expect(within(screen.getByTestId("calendar-week")).getByTestId("calendar-pill-hw7")).toBeTruthy();
  });

  it("Semester: a row per course, a column per week; this week and the busiest marked; a chip opens its item", () => {
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-semester"));
    const grid = screen.getByRole("table", { name: "Week by week" });
    expect(within(grid).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["CS 112", "MA 123"]);
    const heads = within(grid).getAllByTestId("calendar-week-load");
    expect(heads).toHaveLength(8);
    expect(heads[1].textContent).toContain(VIEWS_COPY.thisWeek);
    expect(heads.find((h) => h.textContent?.includes(VIEWS_COPY.busiest))?.textContent).toContain("3 due, 2 exams");
    const chip = within(grid).getByTestId("calendar-mark-mid2");
    expect(chip.getAttribute("aria-label")).toBe("Midterm 2, CS 112, Exam, Fri Mar 20");
    fireEvent.click(chip);
    expect(screen.getByTestId("calendar-popover")).toBeTruthy();
  });
});

describe("an item's card and the form", () => {
  // A Month pill opens the card (ui/Popover); an Agenda row opens in place.
  const openCard = (id: string, _name?: RegExp) => {
    if (!screen.queryByTestId("calendar-month")) fireEvent.click(screen.getByTestId("calendar-view-month"));
    fireEvent.click(screen.getByTestId(`calendar-pill-${id}`));
  };

  it("a Month item opens a card beside it, as a calendar shows an event; Escape closes it and returns focus", async () => {
    renderCalendar();
    fireEvent.click(screen.getByTestId("calendar-view-month"));
    const pill = screen.getByTestId("calendar-pill-hw7");
    fireEvent.click(pill);
    const card = await screen.findByTestId("calendar-popover");
    expect(within(card).getByTestId("calendar-card-title").textContent).toBe("HW 7");
    expect(card.textContent).toContain("CS 112");
    expect(card.textContent).toContain("Homework");
    // no close button and no delete in the card: Escape or a press outside closes it, Delete is in Edit
    expect(within(card).queryByRole("button", { name: /close/i })).toBeNull();
    expect(within(card).queryByTestId("calendar-card-delete")).toBeNull();
    // a card, not a panel: nothing else opens and the page stays usable
    expect(screen.queryByTestId("calendar-panel")).toBeNull();
    expect(screen.getByTestId("calendar-shell").hasAttribute("inert")).toBe(false);
    fireEvent.keyDown(card, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("calendar-popover")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(pill));
  });

  it("an Agenda item opens in its row, not as a card; pressing its title again closes it", async () => {
    renderCalendar();
    const title = within(screen.getByTestId("calendar-item-mid2")).getByRole("button", { name: /Midterm 2/ });
    expect(title.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(title);
    const open = await screen.findByTestId("calendar-expanded-mid2");
    expect(title.getAttribute("aria-expanded")).toBe("true");
    expect(screen.queryByTestId("calendar-popover")).toBeNull();
    // the row is the title: the expansion shows the course, what it covers, the way on to study
    expect(within(open).queryByTestId("calendar-card-title")).toBeNull();
    expect(open.textContent).toContain("CS 112");
    expect(await within(open).findByTestId("calendar-card-coverage")).toBeTruthy();
    expect(within(open).getByTestId("calendar-card-study")).toBeTruthy();
    fireEvent.click(title);
    await waitFor(() => expect(screen.queryByTestId("calendar-expanded-mid2")).toBeNull());
  });

  it("Semester marks the busiest week of the period it shows, not of the weeks from today", () => {
    const may = [a("m1", "Essay", "2026-05-04", "cs"), a("m2", "Lab 9", "2026-05-05", "ma"),
      a("m3", "Final project", "2026-05-06", "cs", "exam"), a("m4", "Quiz 9", "2026-05-07", "ma", "quiz")];
    renderCalendar({ assignments: [...ASSIGNMENTS, ...may] });
    fireEvent.click(screen.getByTestId("calendar-view-semester"));
    fireEvent.click(screen.getByTestId("calendar-next"));
    expect(screen.getByTestId("calendar-period").textContent).toBe("Mar 30 – May 24");
    const heads = within(screen.getByRole("table", { name: "Week by week" })).getAllByTestId("calendar-week-load");
    expect(heads.filter((h) => h.textContent?.includes(VIEWS_COPY.busiest)).map((h) => h.textContent)).toEqual([expect.stringContaining("4 due")]);
    expect(screen.getByTestId("calendar-busiest").textContent).toContain(CALENDAR_COPY.busiest("May 4 – 10"));
  });

  it("an Agenda row's Edit makes the row the form; Escape leaves editing, then closes the row", async () => {
    renderCalendar();
    fireEvent.click(within(screen.getByTestId("calendar-item-hw7")).getByRole("button", { name: /HW 7/ }));
    const open = await screen.findByTestId("calendar-expanded-hw7");
    fireEvent.click(within(open).getByTestId("calendar-card-edit"));
    const field = await within(open).findByTestId("calendar-field-title");
    expect((field as HTMLInputElement).value).toBe("HW 7");
    await waitFor(() => expect(document.activeElement).toBe(field));
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(within(open).queryByTestId("calendar-field-title")).toBeNull());
    // Edit comes back only once the form has left; focus waits for it
    await waitFor(() => expect(document.activeElement).toBe(within(open).getByTestId("calendar-card-edit")));
    fireEvent.keyDown(within(open).getByTestId("calendar-card-edit"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("calendar-expanded-hw7")).toBeNull());
  });

  it("only one item is open: opening another Agenda row closes the first", async () => {
    renderCalendar();
    fireEvent.click(within(screen.getByTestId("calendar-item-hw7")).getByRole("button", { name: /HW 7/ }));
    await screen.findByTestId("calendar-expanded-hw7");
    fireEvent.click(within(screen.getByTestId("calendar-item-q4")).getByRole("button", { name: /Quiz 4/ }));
    await screen.findByTestId("calendar-expanded-q4");
    await waitFor(() => expect(screen.queryByTestId("calendar-expanded-hw7")).toBeNull());
  });

  it("Edit turns the card itself into the item's form; Save writes and shows the card again", async () => {
    const props = renderCalendar();
    openCard("hw7", /HW 7/);
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    const card = screen.getByTestId("calendar-popover");
    // the same card, now a form: no side panel, the calendar stays usable
    expect(screen.queryByTestId("calendar-panel")).toBeNull();
    expect(screen.getByTestId("calendar-shell").hasAttribute("inert")).toBe(false);
    const title = within(card).getByTestId("calendar-field-title") as HTMLInputElement;
    expect(title.value).toBe("HW 7");
    await waitFor(() => expect(document.activeElement).toBe(title));
    fireEvent.change(title, { target: { value: "HW 7: Hash tables" } });
    fireEvent.change(within(card).getByTestId("calendar-field-date"), { target: { value: "2026-03-13" } });
    await act(async () => { fireEvent.click(within(card).getByTestId("calendar-card-save")); });
    expect(api.updateAssignment).toHaveBeenCalledWith("hw7", "u1", expect.objectContaining({ title: "HW 7: Hash tables", due_date: "2026-03-13", course_id: "cs" }));
    expect(props.onReload).toHaveBeenCalled();
    expect(within(card).queryByTestId("calendar-field-title")).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(within(card).getByTestId("calendar-card-edit")));
  });

  it("an empty name is refused in the card, and the form stays", async () => {
    renderCalendar();
    openCard("hw7", /HW 7/);
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    const card = screen.getByTestId("calendar-popover");
    fireEvent.change(within(card).getByTestId("calendar-field-title"), { target: { value: "  " } });
    const saveButton = await within(card).findByTestId("calendar-card-save");
    await act(async () => { fireEvent.click(saveButton); });
    expect(within(card).getByRole("alert").textContent).toBe(PANEL_COPY.needName);
    expect(api.updateAssignment).not.toHaveBeenCalled();
  });

  it("Cancel goes back to the card without saving; Escape while editing does the same", async () => {
    renderCalendar();
    openCard("hw7", /HW 7/);
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    const card = screen.getByTestId("calendar-popover");
    fireEvent.change(within(card).getByTestId("calendar-field-title"), { target: { value: "Something else" } });
    fireEvent.click(await within(card).findByTestId("calendar-card-cancel"));
    expect(within(card).queryByTestId("calendar-field-title")).toBeNull();
    expect(within(card).getByTestId("calendar-card-title").textContent).toBe("HW 7");
    expect(api.updateAssignment).not.toHaveBeenCalled();
    // Edit starts again from the item, not the cancelled change
    fireEvent.click(await within(card).findByTestId("calendar-card-edit"));
    expect((within(card).getByTestId("calendar-field-title") as HTMLInputElement).value).toBe("HW 7");
    fireEvent.keyDown(within(card).getByTestId("calendar-field-title"), { key: "Escape" });
    expect(within(card).queryByTestId("calendar-field-title")).toBeNull();
    expect(screen.getByTestId("calendar-popover")).toBe(card);
  });

  it("the card's type and course are the app's dropdown; Escape closes an open list, not the edit", async () => {
    renderCalendar();
    openCard("hw7", /HW 7/);
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    const card = screen.getByTestId("calendar-popover");
    const type = await within(card).findByTestId("calendar-field-type");
    expect(type.tagName).toBe("BUTTON");
    expect(type.getAttribute("aria-haspopup")).toBe("listbox");
    fireEvent.click(type);
    expect(within(card).getByRole("listbox")).toBeTruthy();
    fireEvent.keyDown(within(card).getByRole("listbox"), { key: "Escape" });
    await waitFor(() => expect(within(card).queryByRole("listbox")).toBeNull());
    expect(within(card).getByTestId("calendar-field-title")).toBeTruthy();
    fireEvent.click(within(card).getByTestId("calendar-field-course"));
    fireEvent.click(within(card).getByTestId("calendar-field-course-ma"));
    await act(async () => { fireEvent.click(within(card).getByTestId("calendar-card-save")); });
    expect(api.updateAssignment).toHaveBeenCalledWith("hw7", "u1", expect.objectContaining({ course_id: "ma" }));
  });

  it("with a card open, clicking another item opens that one's card and it stays open", async () => {
    renderCalendar();
    openCard("hw7");
    expect(within(await screen.findByTestId("calendar-popover")).getByTestId("calendar-card-title").textContent).toBe("HW 7");
    const other = screen.getByTestId("calendar-pill-q4");
    // a real click: the press lands outside the open card first, then the click
    fireEvent.pointerDown(other);
    fireEvent.mouseDown(other);
    fireEvent.pointerUp(other);
    fireEvent.mouseUp(other);
    fireEvent.click(other);
    // past the close's delayed refocus (a frame), the new card is still there
    await new Promise((r) => setTimeout(r, 80));
    const card = screen.getByTestId("calendar-popover");
    expect(within(card).getByTestId("calendar-card-title").textContent).toBe("Quiz 4");
  });

  it("switching straight to another item's card does not hand focus back to the first (it would close the new card)", async () => {
    renderCalendar();
    openCard("hw7");
    await screen.findByTestId("calendar-popover");
    const first = screen.getByTestId("calendar-pill-hw7");
    // the order a browser gives: the click opens the next card, the first is swapped out
    fireEvent.click(screen.getByTestId("calendar-pill-q4"));
    await new Promise((r) => setTimeout(r, 80));
    expect(document.activeElement).not.toBe(first);
    expect(within(screen.getByTestId("calendar-popover")).getByTestId("calendar-card-title").textContent).toBe("Quiz 4");
  });

  it("a delete that finishes after another item opened leaves that item's card open and its focus alone", async () => {
    renderCalendar();
    let finish!: (v: { deleted: boolean }) => void;
    api.deleteAssignment.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
    openCard("hw7");
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    fireEvent.click(await screen.findByTestId("calendar-card-delete"));
    await act(async () => { fireEvent.click(screen.getByTestId("calendar-card-delete")); });
    expect(api.deleteAssignment).toHaveBeenCalledWith("hw7", "u1");
    // still deleting: the student opens Quiz 4
    fireEvent.click(screen.getByTestId("calendar-pill-q4"));
    const card = await screen.findByTestId("calendar-popover");
    expect(within(card).getByTestId("calendar-card-title").textContent).toBe("Quiz 4");
    const focused = document.activeElement;
    await act(async () => { finish({ deleted: true }); });
    await new Promise((r) => setTimeout(r, 80));
    expect(within(screen.getByTestId("calendar-popover")).getByTestId("calendar-card-title").textContent).toBe("Quiz 4");
    expect(document.activeElement).toBe(focused);
  });

  it("Escape in an open dropdown closes the list, not the side panel holding it", async () => {
    const undated = { ...a("read", "Reading response", "", "cs"), due_date: null } as unknown as Assignment;
    renderCalendar({ assignments: [...ASSIGNMENTS, undated] });
    fireEvent.click(within(screen.getByTestId("calendar-undated")).getByRole("button", { name: /Set a date for Reading response/ }));
    const panel = screen.getByTestId("calendar-panel");
    const type = within(panel).getByTestId("calendar-field-type");
    fireEvent.click(type);
    const list = within(panel).getByRole("listbox");
    fireEvent.keyDown(list, { key: "Escape" });
    expect(within(panel).queryByRole("listbox")).toBeNull();
    expect(screen.getByTestId("calendar-panel")).toBe(panel);
    expect(document.activeElement).toBe(type);
    // with no list open, Escape closes the panel as before
    fireEvent.keyDown(type, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("calendar-panel")).toBeNull());
  });

  it("Add to Google is Google's G in the card's header; once sent it shows a tick and says On Google Calendar", async () => {
    renderCalendar({ googleConnected: true });
    openCard("mid2");
    const google = await screen.findByTestId("calendar-card-google");
    expect(google.getAttribute("aria-label")).toBe(CARD_COPY.google);
    await act(async () => { fireEvent.click(google); });
    expect(api.exportToGoogleCalendar).toHaveBeenCalledWith("u1", ["mid2"]);
    const sent = screen.getByTestId("calendar-card-google") as HTMLButtonElement;
    expect(sent.disabled).toBe(true);
    expect(sent.getAttribute("aria-label")).toBe(CARD_COPY.onGoogle);
    expect(screen.getByTestId("calendar-card-provenance").textContent).toContain(CARD_COPY.onGoogle);
  });

  it("the card names the course in full and where the date came from; an item already on Google shows it as done", async () => {
    const synced = { ...a("mid2", "Midterm 2", "2026-03-20", "cs", "exam"), course_name: "Data Structures", source: "syllabus", google_event_id: "g1" } as Assignment;
    renderCalendar({ googleConnected: true, assignments: [synced] });
    openCard("mid2");
    const card = await screen.findByTestId("calendar-popover");
    expect(card.textContent).toContain("CS 112 · Data Structures");
    expect(within(card).getByTestId("calendar-card-provenance").textContent).toBe(`${CARD_COPY.fromSyllabus} · ${CARD_COPY.onGoogle}`);
    const google = within(card).getByTestId("calendar-card-google") as HTMLButtonElement;
    expect(google.disabled).toBe(true);
    expect(google.getAttribute("aria-label")).toBe(CARD_COPY.onGoogle);
  });

  it("shows a Gradescope deadline and opens a guide scoped to its assignment", async () => {
    const assignment = {
      ...a("hw1", "Homework 1", "2026-03-20", "cs", "homework"),
      source: "gradescope", semester: "Spring 2026",
    };
    renderCalendar({ assignments: [assignment] });
    openCard("hw1");
    const card = await screen.findByTestId("calendar-popover");
    expect(within(card).getByTestId("calendar-card-provenance")).toHaveTextContent("From Gradescope");
    expect(within(card).getByTestId("calendar-card-study")).toHaveAttribute(
      "href", "/study/guide?course=cs&assignment=hw1&semester=Spring+2026",
    );
  });

  it("what an exam covers: a count, its concepts weakest first with their mastery, and Study these", async () => {
    renderCalendar();
    openCard("mid2", /Midterm 2/);
    const coverage = await screen.findByTestId("calendar-card-coverage");
    expect(coverage.textContent).toContain(CARD_COPY.covers(3, 1));
    const rows = within(coverage).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["HeapsNeeds work", "TriesIn progress", "Hash tablesMastered"]);
    const study = screen.getByTestId("calendar-card-study");
    expect(study.textContent).toBe(CARD_COPY.studyThese);
    expect(study.getAttribute("href")).toBe("/flashcards?course=cs&concepts=Heaps%7CTries%7CHash+tables");
  });

  it("an item its outline links to nothing: no coverage, and Go study opens the course in Study", async () => {
    renderCalendar();
    openCard("hw7", /HW 7/);
    const study = await screen.findByTestId("calendar-card-study");
    expect(study.textContent).toBe(CARD_COPY.goStudy);
    expect(study.getAttribute("href")).toBe("/study?course=cs");
    expect(screen.queryByTestId("calendar-card-coverage")).toBeNull();
  });

  it("with Study hidden there is no study link", async () => {
    flags.hide_study = "on";
    renderCalendar();
    openCard("mid2", /Midterm 2/);
    await screen.findByTestId("calendar-card-coverage");
    expect(screen.queryByTestId("calendar-card-study")).toBeNull();
  });

  it("no Add to Google in the card while Google is not connected", async () => {
    renderCalendar();
    openCard("mid2", /Midterm 2/);
    await screen.findByTestId("calendar-popover");
    expect(screen.queryByTestId("calendar-card-google")).toBeNull();
  });

  it("an open card shows the reloaded item; deleted elsewhere, it closes", async () => {
    const base = {
      courses: COURSES, now: NOW, googleConnected: false, importingGoogle: false, disconnectArmed: false,
      onImportSyllabus: vi.fn(), onConnectGoogle: vi.fn(), onSyncGoogle: vi.fn(), onViewGoogleEvents: vi.fn(),
      onDisconnectGoogle: vi.fn(), onExportCsv: vi.fn(), onReload: vi.fn(),
    };
    const view = render(<CalendarV2 {...base} assignments={ASSIGNMENTS} />);
    openCard("hw7", /HW 7/);
    await screen.findByTestId("calendar-popover");
    const renamed = ASSIGNMENTS.map((x) => (x.id === "hw7" ? { ...x, title: "HW 7: Hash tables", course_id: "ma" } : x));
    view.rerender(<CalendarV2 {...base} assignments={renamed} />);
    const card = screen.getByTestId("calendar-popover");
    expect(within(card).getByTestId("calendar-card-title").textContent).toBe("HW 7: Hash tables");
    expect(card.textContent).toContain("MA 123");
    view.rerender(<CalendarV2 {...base} assignments={ASSIGNMENTS.filter((x) => x.id !== "hw7")} />);
    await waitFor(() => expect(screen.queryByTestId("calendar-popover")).toBeNull());
  });

  it("Delete is in Edit only, bottom-left: it asks twice, then deletes and closes", async () => {
    const props = renderCalendar();
    openCard("q4");
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    fireEvent.click(await screen.findByTestId("calendar-card-delete"));
    const armed = screen.getByTestId("calendar-card-delete");
    expect(armed.textContent).toBe(CARD_COPY.confirmDelete);
    expect(armed.getAttribute("aria-label")).toBe(CARD_COPY.confirmDeleteLabel);
    expect(api.deleteAssignment).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(armed); });
    expect(api.deleteAssignment).toHaveBeenCalledWith("q4", "u1");
    expect(props.onReload).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId("calendar-popover")).toBeNull());
  });

  it("a failed delete keeps the card open and says so", async () => {
    api.deleteAssignment.mockRejectedValueOnce(new Error("boom"));
    const props = renderCalendar();
    openCard("q4");
    fireEvent.click(await screen.findByTestId("calendar-card-edit"));
    fireEvent.click(await screen.findByTestId("calendar-card-delete"));
    await act(async () => { fireEvent.click(screen.getByTestId("calendar-card-delete")); });
    expect(screen.getByTestId("calendar-popover")).toBeTruthy();
    expect(screen.getByTestId("calendar-card-delete-error").getAttribute("role")).toBe("alert");
    expect(props.onReload).not.toHaveBeenCalled();
  });

  it("a More action that only closes the menu hands focus back to More; Add a date's panel returns it there", async () => {
    const user = userEvent.setup();
    const props = renderCalendar();
    const more = screen.getByTestId("calendar-more");
    await user.click(more);
    await user.click(screen.getByRole("menuitem", { name: CALENDAR_COPY.exportCsv }));
    expect(props.onExportCsv).toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(more));
    await user.click(more);
    await user.click(screen.getByTestId("calendar-add-date"));
    // The panel (ui/Sheet) opens on its first field and keeps focus: the
    // closing menu does not take it back to More.
    expect(screen.getByRole("heading", { name: PANEL_COPY.newTitle })).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(within(screen.getByTestId("calendar-panel")).getByTestId("calendar-field-title")));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(more));
  });

  it("Disconnect in More asks twice: the first click arms it and keeps the menu open", async () => {
    const user = userEvent.setup();
    const props = renderCalendar({ googleConnected: true });
    await user.click(screen.getByTestId("calendar-more"));
    await user.click(screen.getByTestId("calendar-disconnect-google"));
    expect(props.onDisconnectGoogle).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("calendar-more-menu")).toBeTruthy();
  });

  it("More → Add a date saves a new one; Google sends one when connected", async () => {
    const user = userEvent.setup();
    renderCalendar({ googleConnected: true });
    await user.click(screen.getByTestId("calendar-more"));
    await user.click(screen.getByTestId("calendar-add-date"));
    const panel = screen.getByTestId("calendar-panel");
    expect(within(panel).getByRole("heading", { name: PANEL_COPY.newTitle })).toBeTruthy();
    await act(async () => { fireEvent.click(within(panel).getByTestId("calendar-panel-save")); });
    expect(within(panel).getByRole("alert").textContent).toBe(PANEL_COPY.needName);
    fireEvent.change(within(panel).getByTestId("calendar-field-title"), { target: { value: "Quiz 5" } });
    // the app's dropdown (CustomSelect): open it, pick Quiz
    fireEvent.click(within(panel).getByTestId("calendar-field-type"));
    fireEvent.click(within(panel).getByTestId("calendar-field-type-quiz"));
    await act(async () => { fireEvent.click(within(panel).getByTestId("calendar-panel-save")); });
    expect(api.saveAssignments).toHaveBeenCalledWith("u1", [expect.objectContaining({ title: "Quiz 5", due_date: "2026-03-11", assignment_type: "quiz", course_id: "cs" })]);
    expect(screen.queryByTestId("calendar-panel")).toBeNull();
    fireEvent.click(within(screen.getByTestId("calendar-item-mid2")).getByRole("button", { name: /Midterm 2/ }));
    await act(async () => { fireEvent.click(await screen.findByTestId("calendar-card-google")); });
    expect(api.exportToGoogleCalendar).toHaveBeenCalledWith("u1", ["mid2"]);
  });
});

it("nothing on it: the empty state's import, add and Google", () => {
  const props = renderCalendar({ assignments: [] });
  expect(screen.getByTestId("calendar-empty")).toBeTruthy();
  fireEvent.click(screen.getByTestId("calendar-empty-import"));
  expect(props.onImportSyllabus).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: CALENDAR_COPY.emptyGoogle }));
  expect(props.onConnectGoogle).toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("calendar-empty-add"));
  expect(screen.getByTestId("calendar-panel")).toBeTruthy();
});
