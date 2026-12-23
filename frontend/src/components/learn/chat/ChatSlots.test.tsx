// @vitest-environment jsdom
/**
 * The chat-first Tutor's screens (port map
 * docs/learning-loop/w8-tutor-chat-port-map.md): New session opens on one
 * message box, the session panel is the artifacts pane. The course page's own
 * tests are ChatCourse.test.tsx.
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ToastProvider } from "@/components/ToastProvider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true, username: "Andres Lopez" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../useRetentionNav", () => ({ useStudyNavShown: () => true }));
const flagged = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", async (orig) => ({ ...(await orig<typeof import("@/context/FlagsContext")>()),
  useFlagMap: () => ({ flags: flagged.flags, ready: true }), useFlag: (key: string) => flagged.flags[key] ?? "off" }));
vi.mock("next/link", () => ({
  default: React.forwardRef<HTMLAnchorElement, React.AnchorHTMLAttributes<HTMLAnchorElement>>(function LinkStub(props, ref) {
    return <a ref={ref} {...props} />;
  }),
}));
const api = {
  getUpcomingAssignments: vi.fn(), getFlashcards: vi.fn(), listNotes: vi.fn(), listGuides: vi.fn(), listAttempts: vi.fn(),
};
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()),
  getUpcomingAssignments: (...a: unknown[]) => api.getUpcomingAssignments(...a),
  getFlashcards: (...a: unknown[]) => api.getFlashcards(...a), listNotes: (...a: unknown[]) => api.listNotes(...a) }));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: (...a: unknown[]) => api.listGuides(...a) }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: (...a: unknown[]) => api.listAttempts(...a) }));
const made = { listArtifacts: vi.fn(), listMistakes: vi.fn() };
vi.mock("./artifacts/api", async (orig) => ({ ...(await orig<typeof import("./artifacts/api")>()),
  listArtifacts: (...a: unknown[]) => made.listArtifacts(...a), listMistakes: (...a: unknown[]) => made.listMistakes(...a) }));

import type { GraphEdge, GraphNode } from "@/lib/data";
import type { EnrolledCourse } from "@/lib/api";
import { HomeSlot, RailSlot, useSessionArtifacts } from "./ChatSlots";
import { SessionMap } from "../tutor/SessionMap";
import { ShellAsideProvider, ShellAsideSlot } from "@/components/ShellAside";
import { greeting } from "@/lib/greeting";

beforeEach(() => {
  api.getUpcomingAssignments.mockResolvedValue({ assignments: [] });
  api.getFlashcards.mockResolvedValue({ flashcards: [{ id: "c1", topic: "Trees", course_id: "cs", front: "What is a leaf?", back: "No children." }] });
  api.listNotes.mockResolvedValue({ notes: [] });
  api.listGuides.mockResolvedValue({ guides: [] });
  api.listAttempts.mockResolvedValue({ attempts: [] });
  made.listArtifacts.mockResolvedValue({ artifacts: [] });
  made.listMistakes.mockResolvedValue({ mistakes: [] });
});
afterEach(() => {
  cleanup();
  push.mockReset();
  vi.useRealTimers();
  window.localStorage.clear();
});

const node = (id: string, name: string, skill: number | null): GraphNode =>
  ({ id, name, mastery_score: skill ?? 0, mastery_tier: skill == null ? "unexplored" : skill >= 0.8 ? "mastered" : skill >= 0.3 ? "learning" : "struggling", skill } as unknown as GraphNode);
const NODES = [node("ar", "Arrays", 0.9), node("st", "Stacks", 0.44), node("ht", "Hash tables", 0.22)];
const EDGES: GraphEdge[] = [{ source: "ar", target: "st", strength: 1, relationship_type: "prerequisite" }, { source: "st", target: "ht", strength: 1, relationship_type: "prerequisite" }];

const COURSES = [
  { course_id: "cs", course_code: "CS 112", course_name: "Data Structures", color: "#207878" },
  { course_id: "ma", course_code: "MA 242", course_name: "Linear Algebra", color: "#7030a8" },
] as unknown as EnrolledCourse[];

function home(over: Partial<React.ComponentProps<typeof HomeSlot>> = {}) {
  const props: React.ComponentProps<typeof HomeSlot> = {
    courses: COURSES, onCourse: vi.fn(), startWith: { id: "ht", name: "Hash tables" },
    busy: false, courseId: "cs", nodes: [], onPick: vi.fn(), onType: vi.fn(), ...over,
  };
  // a deck opens in the Flashcards review, which toasts (the app's root provides it)
  render(<ToastProvider><HomeSlot {...props} /></ToastProvider>);
  return props;
}

/** The home is shown (it waits for an unseen course's reads, then its heading takes focus). */
const shown = () => waitFor(() => expect(screen.getByTestId("chat-home")).not.toHaveAttribute("aria-busy"));

describe("New session", () => {
  it("greets by first name and starts a session named for what is typed", () => {
    const p = home();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(greeting(new Date(), "Andres"));
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(p.onType).not.toHaveBeenCalled(); // nothing typed
    fireEvent.change(box, { target: { value: "  recursion for the midterm " } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(p.onType).toHaveBeenCalledWith("recursion for the midterm", [], []);
  });

  it("the box has the + (the course's Library files), and no + without the Library", () => {
    home({ attach: { documents: [], courseId: "c1", courses: [], uploadHref: "/library" } });
    expect(within(screen.getByTestId("chat-home-box")).getByTestId("tutor-attach")).toHaveAccessibleName("Attach material");
    cleanup();
    home({ attach: { documents: [], courseId: "c1", courses: [], uploadHref: null } });
    expect(screen.queryByTestId("tutor-attach")).toBeNull();
  });

  it("names the course it starts in beside Send, level with it; its menu moves to another course", async () => {
    const user = userEvent.setup();
    const p = home();
    await shown();
    const course = screen.getByTestId("chat-home-box-course");
    expect(course).toHaveTextContent(/^CS 112$/);
    expect(course).toHaveAccessibleName("Course: CS 112. Change course");
    // one height for the chip and Send, so they sit on one line in the box's bottom row
    expect(course).toHaveTwStyle({ height: "32px" });
    expect(screen.getByTestId("chat-home-box-send")).toHaveTwStyle({ height: "32px" });

    await user.click(course);
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitemradio").map((i) => i.textContent?.trim())).toEqual(["CS 112Data Structures", "MA 242Linear Algebra"]);
    expect(screen.getByTestId("chat-home-box-course-cs")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("chat-home-box-course-ma")).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByTestId("chat-home-box-course-ma"));
    expect(p.onCourse).toHaveBeenCalledTimes(1);
    expect(p.onCourse).toHaveBeenCalledWith("ma");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("the course menu works from the keyboard, and the course it is already in changes nothing", async () => {
    const user = userEvent.setup();
    const p = home();
    await shown();
    const course = screen.getByTestId("chat-home-box-course");
    course.focus();
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("chat-home-box-course-cs")).toHaveFocus();
    await user.keyboard("{Enter}"); // the current course
    expect(p.onCourse).not.toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();

    await user.keyboard("{Enter}");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(course).toHaveFocus();
    expect(p.onCourse).not.toHaveBeenCalled();

    await user.keyboard("{Enter}{ArrowDown}{Enter}");
    expect(p.onCourse).toHaveBeenCalledWith("ma");
  });

  it("with one course the chip is a label, not a control", () => {
    home({ courses: COURSES.slice(0, 1) });
    const course = screen.getByTestId("chat-home-box-course");
    expect(course).toHaveTextContent(/^CS 112$/);
    expect(course.tagName).toBe("SPAN");
    expect(course.querySelector("svg")).toBeNull(); // no chevron
    expect(screen.queryByRole("button", { name: /Change course/ })).toBeNull();
    expect(course).toHaveTwStyle({ height: "32px" });
  });

  it("offers New plan starts under the box: a concept goes in as the student's own pick, and nothing is due", () => {
    const p = home();
    const ids = within(screen.getByTestId("chat-suggestions")).getAllByRole("button").map((b) => b.dataset.testid);
    expect(ids).toEqual(["chat-suggest-concept"]);
    fireEvent.click(screen.getByTestId("chat-suggest-concept"));
    expect(p.onPick).toHaveBeenCalledWith({ concept: "ht" });
    expect(screen.queryByTestId("chat-suggest-ask")).toBeNull();
    expect(screen.queryByTestId("chat-suggest-review")).toBeNull();
    expect(screen.getByTestId("chat-home")).toHaveTextContent("Ask anything about your courses, or make a plan to study for something.");
  });

  it("typing in the box starts a chat with that message", () => {
    const p = home();
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "How do hash tables resize?" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(p.onType).toHaveBeenCalledWith("How do hash tables resize?", [], []);
  });

  it("holds every start while busy", () => {
    const p = home({ busy: true });
    const box = within(screen.getByTestId("chat-home-box")).getByRole("textbox");
    fireEvent.change(box, { target: { value: "trees" } });
    fireEvent.click(screen.getByTestId("chat-home-box-send"));
    expect(p.onType).not.toHaveBeenCalled();
    expect((screen.getByTestId("chat-suggest-concept") as HTMLButtonElement).disabled).toBe(true);
  });

  it("waits for a course this browser has not seen, then shows the home whole and remembers its card", async () => {
    home();
    const block = screen.getByTestId("chat-home").firstElementChild as HTMLElement;
    expect(screen.getByTestId("chat-home")).toHaveAttribute("aria-busy", "true");
    expect(block).toHaveTwStyle({ visibility: "hidden" });
    await screen.findByTestId("artifact-row-cards:Trees");
    expect(screen.getByTestId("chat-home")).not.toHaveAttribute("aria-busy");
    expect(block).not.toHaveTwStyle({ visibility: "hidden" });
    expect(JSON.parse(window.localStorage.getItem("sapling.tutor.recentShape") ?? "{}").by.cs).toBe("0");
  });

  it("stops waiting after a second: the home shows with a one-row skeleton", () => {
    vi.useFakeTimers();
    api.getFlashcards.mockReturnValue(new Promise(() => {})); // the reads never land
    home();
    const block = screen.getByTestId("chat-home").firstElementChild as HTMLElement;
    expect(block).toHaveTwStyle({ visibility: "hidden" });
    act(() => { vi.advanceTimersByTime(1000); });
    expect(block).not.toHaveTwStyle({ visibility: "hidden" });
    expect(screen.getByTestId("chat-home-recent-skeleton").querySelectorAll(":scope > div > div")).toHaveLength(3);
  });

  it("never hides on a switch to an unseen course: the skeleton keeps the card that was on screen", async () => {
    const props: React.ComponentProps<typeof HomeSlot> = {
      courses: COURSES, onCourse: vi.fn(), startWith: null,
      busy: false, courseId: "cs", nodes: [], onPick: vi.fn(), onType: vi.fn(),
    };
    const { rerender } = render(<ToastProvider><HomeSlot {...props} /></ToastProvider>);
    await screen.findByTestId("artifact-row-cards:Trees"); // the first load is over: one tile
    api.getFlashcards.mockReturnValue(new Promise(() => {})); // the next course's reads are still out
    rerender(<ToastProvider><HomeSlot {...props} courseId="ma" /></ToastProvider>);
    expect(screen.getByTestId("chat-home")).not.toHaveAttribute("aria-busy");
    expect(screen.getByTestId("chat-home").firstElementChild).not.toHaveTwStyle({ visibility: "hidden" });
    expect(screen.getByTestId("chat-home-recent-skeleton").querySelectorAll(":scope > div > div")).toHaveLength(1);
  });

  it("shows a seen course at once, its skeleton the shape its card had", () => {
    window.localStorage.setItem("sapling.tutor.recentShape", JSON.stringify({ user: "u1", by: { cs: "010" } }));
    api.getFlashcards.mockReturnValue(new Promise(() => {}));
    home();
    expect(screen.getByTestId("chat-home").firstElementChild).not.toHaveTwStyle({ visibility: "hidden" });
    const tiles = [...screen.getByTestId("chat-home-recent-skeleton").querySelectorAll(":scope > div > div")];
    expect(tiles.map((t) => t.children.length)).toEqual([2, 3, 2]);
  });

  it("shows the course's recent artifacts, and opens one full screen where there is no window beside the page", async () => {
    home();
    fireEvent.click(await screen.findByTestId("artifact-row-cards:Trees"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("true");
  });

  it("opens a recent artifact in the window beside the page, keeping the home, and closes it", async () => {
    const props: React.ComponentProps<typeof HomeSlot> = {
      courses: COURSES, onCourse: vi.fn(), startWith: null,
      busy: false, courseId: "cs", nodes: [], onPick: vi.fn(), onType: vi.fn(),
    };
    render(
      <ToastProvider>
        <ShellAsideProvider>
          <div data-testid="page"><HomeSlot {...props} /></div>
          <ShellAsideSlot />
        </ShellAsideProvider>
      </ToastProvider>,
    );
    fireEvent.click(await screen.findByTestId("artifact-row-cards:Trees"));
    const pane = screen.getByTestId("artifact-pane");
    expect(pane.dataset.wide).toBe("false");
    expect(document.querySelector("[data-shell-aside]")).toContainElement(pane);
    expect(within(screen.getByTestId("page")).getByTestId("chat-home-box")).toBeInTheDocument(); // the home stays
    fireEvent.click(screen.getByTestId("artifact-pane-close"));
    await waitFor(() => expect(screen.queryByTestId("artifact-pane")).toBeNull());
  });
});

/** The panel with the session's artifacts read as LoopLearn reads them. */
function Rail({ onHide, materials = [] }: { onHide: () => void; materials?: { id: string; file_name: string }[] }) {
  const arts = useSessionArtifacts({
    plan: [{ node_id: "st", concept_name: "Stacks", kind: "learn" }, { node_id: "ht", concept_name: "Hash tables", kind: "learn" }],
    currentNodeId: "st", skills: [{ nodeId: "st", name: "Stacks", score: 0.44 }], skillWords: false,
    courseId: "cs", starting: [], closed: false, materials, hasMap: true,
  });
  const [openId, setOpenId] = React.useState<string | null>(null);
  return (
    <RailSlot arts={arts} courseId="cs" skillWords={false} sessionId={null} openId={openId} setOpenId={setOpenId}
      onHide={onHide} map={<SessionMap nodes={NODES} edges={EDGES} />} />
  );
}
function rail(materials?: { id: string; file_name: string }[]) {
  const onHide = vi.fn();
  render(<ToastProvider><Rail onHide={onHide} materials={materials} /></ToastProvider>);
  return { onHide };
}

describe("the session's panel", () => {
  it("lists the plan, the map, the course's cards and practice on the plan, and hides like the panel", async () => {
    const p = rail();
    await screen.findByTestId("artifact-row-cards:Trees");
    const tiles = within(screen.getByTestId("artifact-list")).getAllByRole("button").map((b) => b.dataset.testid);
    // the session's own first (plan, map), then what the course holds
    expect(tiles).toEqual(["artifact-row-plan", "artifact-row-map", "artifact-row-cards:Trees", "artifact-row-practice"]);
    expect(within(screen.getByTestId("artifact-group-session")).getAllByRole("button")).toHaveLength(2);
    expect(within(screen.getByTestId("artifact-group-course")).getAllByRole("button")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("tutor-panel-hide"));
    expect(p.onHide).toHaveBeenCalled();
  });

  it("lists the course's files only while the Library is shown (`hide_library`)", async () => {
    rail([{ id: "d1", file_name: "Lecture 4.pdf" }]);
    expect(await screen.findByTestId("artifact-row-material:d1")).toBeTruthy();
    cleanup();
    flagged.flags = { hide_library: "on" };
    try {
      rail([{ id: "d1", file_name: "Lecture 4.pdf" }]);
      await screen.findByTestId("artifact-row-cards:Trees");
      expect(screen.queryByTestId("artifact-row-material:d1")).toBeNull();
    } finally {
      flagged.flags = {};
    }
  });

  it("goes full screen and back", async () => {
    rail();
    fireEvent.click(await screen.findByTestId("artifact-row-plan"));
    // docked: its own panel, at the student's width, with the resize handle in the gap
    expect(screen.getByTestId("artifact-pane").style.width).toBe("440px");
    expect(screen.getByTestId("tutor-panel-resize")).toHaveAttribute("aria-controls", "tutor-artifact-pane");
    fireEvent.click(screen.getByTestId("artifact-pane-wide"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("true");
    // full screen: nothing to resize against
    expect(screen.queryByTestId("tutor-panel-resize")).toBeNull();
    fireEvent.click(screen.getByTestId("artifact-pane-wide"));
    expect(screen.getByTestId("artifact-pane").dataset.wide).toBe("false");
    expect(screen.getByTestId("tutor-panel-resize")).toBeInTheDocument();
  });
});

describe("the session's panel as its own window", () => {
  it("renders beside the page, in ShellFrame's slot, when the layout has one", async () => {
    render(
      <ToastProvider>
        <ShellAsideProvider>
          <div data-testid="page"><Rail onHide={vi.fn()} /></div>
          <ShellAsideSlot />
        </ShellAsideProvider>
      </ToastProvider>,
    );
    const pane = await screen.findByTestId("artifact-pane");
    // not inside the page: in the slot, with its handle, in the popping-out window
    expect(within(screen.getByTestId("page")).queryByTestId("artifact-pane")).toBeNull();
    const slot = document.querySelector("[data-shell-aside]") as HTMLElement;
    expect(slot).toContainElement(pane);
    expect(within(screen.getByTestId("tutor-panel-window")).getByTestId("tutor-panel-resize")).toBeInTheDocument();
    expect(pane.className).toContain("rounded-md");
  });

  it("stays inside the page where the layout has no slot", async () => {
    rail();
    const pane = await screen.findByTestId("artifact-pane");
    expect(document.querySelector("[data-shell-aside]")).toBeNull();
    expect(screen.getByTestId("tutor-panel-window")).toContainElement(pane);
    expect(pane.className).toContain("rounded-[--spacing(3.5)]");
  });
});
