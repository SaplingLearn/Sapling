// @vitest-environment jsdom
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", async () => (await import("@/test-utils/mockNavigation")).navigation);
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlagMap: () => ({ flags: {}, ready: true }) }));
vi.mock("next/link", () => ({
  default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({
  getCourses: vi.fn(),
  getFlashcards: vi.fn(),
  generateFlashcards: vi.fn(),
  getGraph: vi.fn(),
  getAllAssignments: vi.fn(),
}));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: vi.fn(), refreshTopicChecklist: vi.fn() }));
vi.mock("@/lib/flashcardSetsApi", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/flashcardSetsApi")>()),
  listFlashcardSets: vi.fn(),
  createFlashcardSet: vi.fn(),
  updateFlashcardSet: vi.fn(),
  deleteFlashcardSet: vi.fn(),
  suggestFlashcardSet: vi.fn(),
}));

import { getAllAssignments, getCourses, getFlashcards, getGraph } from "@/lib/api";
import { createFlashcardSet, listFlashcardSets, suggestFlashcardSet, type FlashcardSet } from "@/lib/flashcardSetsApi";
import { prefetchReads } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { getTopicChecklist, type TopicChecklist } from "@/lib/topicChecklistApi";
import { ToastProvider } from "../../ToastProvider";
import { cardsSetup } from "./cards";
import { CardsSetupDialog } from "./CardsSetupDialog";
import { CARDS_DEFAULTS, type CardsSettings } from "./cardsModel";
import type { ToolContext } from "./types";

const PAST = "2020-01-01T00:00:00Z";
const node = (id: string, name: string, tier: string) => ({ id, course_id: "c1", concept_name: name, mastery_tier: tier, mastery_score: 0.5 });
const NODES = [node("n1", "Variables", "mastered"), node("n2", "Recursion", "struggling"), node("n3", "Sorting", "unexplored"), node("n4", "Pointers", "learning")];
const EDGES = [{ source: "n1", target: "n2", relationship_type: "prerequisite" }];
const card = (id: string, topic: string, due_at: string | null = null) => ({ id, topic, front: "q", back: "a", course_id: "c1", due_at });
const CARDS = [card("v1", "Variables", PAST), card("v2", "Variables"), card("r1", "Recursion", PAST), card("p1", "Pointers"), card("d1", "CS Basics")];
const SET: FlashcardSet = {
  id: "s2", name: "Pointers only", course_id: "c1", concepts: ["Pointers"], options: { only_due: false, shuffle: true }, exam_id: null,
  created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z",
};

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  userId: "u1", courseId: "c1", courseLabel: "CS101", exam: { id: "e1", title: "Midterm 1" },
  scopeConceptIds: ["n1", "n2"], returnTo: "/study?course=c1", onNavigate: vi.fn(), ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(getCourses).mockResolvedValue({ courses: [{ course_id: "c1", course_code: "CS101", course_name: "Intro to CS" }] } as never);
  vi.mocked(getFlashcards).mockResolvedValue({ flashcards: CARDS } as never);
  vi.mocked(getGraph).mockResolvedValue({ nodes: NODES, edges: EDGES, stats: {} } as never);
  vi.mocked(getAllAssignments).mockResolvedValue({ assignments: [] } as never);
  vi.mocked(getTopicChecklist).mockResolvedValue({ topics: [] } as unknown as TopicChecklist);
  vi.mocked(listFlashcardSets).mockResolvedValue({ sets: [SET] });
});

function open(settings: CardsSettings = CARDS_DEFAULTS, c: ToolContext = ctx()) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  render(
    <ToastProvider>
      <CardsSetupDialog open onClose={onClose} ctx={c} settings={settings} onSave={onSave} />
    </ToastProvider>,
  );
  return { onSave, onClose, ctx: c, user: userEvent.setup() };
}

const row = (name: string) => screen.findByRole("checkbox", { name: new RegExp(`^${name}`) });
const foot = () => screen.getByTestId("study-setup-cards-foot").textContent;
const total = () => screen.getByTestId("study-setup-cards-total").textContent;

describe("the Flashcards setup dialog", () => {
  it("opens on the hub's scope, grouped by unit, and its total follows the ticks", async () => {
    const { user } = open();
    expect(screen.getByTestId("study-setup-cards")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Practice flashcards" })).toBeInTheDocument();
    expect(await row("Variables")).toHaveAttribute("aria-checked", "true");
    expect(await row("Recursion")).toHaveAttribute("aria-checked", "true");
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("Intro to CS", { exact: false })).toBeInTheDocument();
    expect(total()).toBe("3 cards");
    expect(foot()).toBe("3 cards · ready now");
    // A concept with no cards: 5 new ones (the default) get written first.
    await user.click(await row("Sorting"));
    expect(total()).toBe("8 cards");
    expect(foot()).toBe("8 cards · 5 new ones get written first");
    await user.click(screen.getByRole("radio", { name: "3" }));
    expect(total()).toBe("6 cards");
    // A whole unit at once, with its mixed state.
    const unit = screen.getByRole("checkbox", { name: "Select all of Your own" });
    expect(unit).toHaveAttribute("aria-checked", "false");
    await user.click(unit);
    expect(await row("CS Basics")).toHaveAttribute("aria-checked", "true");
  });

  it("Only what's due never writes cards, and is not offered when due dates are untracked", async () => {
    const { user } = open();
    await row("Variables");
    await user.click(screen.getByRole("switch", { name: "Only what's due" }));
    expect(total()).toBe("2 cards");
    expect(screen.getByText("2 to review across your pick")).toBeInTheDocument();
    await user.click(await row("Sorting"));
    expect(foot()).toBe("2 cards · ready now");
  });

  it("hides Only what's due without due dates", async () => {
    vi.mocked(getFlashcards).mockResolvedValue({ flashcards: CARDS.map(c => ({ ...c, due_at: null })) } as never);
    open();
    await row("Variables");
    expect(screen.queryByRole("switch", { name: "Only what's due" })).toBeNull();
    expect(screen.getByRole("switch", { name: "Shuffle" })).toHaveAttribute("aria-checked", "true");
  });

  it("Start keeps the settings and leaves for the page's starting link", async () => {
    const { user, onSave, onClose, ctx: c } = open();
    await user.click(await row("Sorting"));
    await user.click(screen.getByRole("switch", { name: "Shuffle" }));
    await user.click(screen.getByTestId("study-setup-cards-start"));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ concepts: ["Sorting", "Variables", "Recursion"], shuffle: false }));
    expect(onClose).toHaveBeenCalled();
    expect(c.onNavigate).toHaveBeenCalledWith("/flashcards?course=c1&concepts=Sorting%7CVariables%7CRecursion&start=1&shuffle=0");
  });

  it("Save for next time keeps them without starting; the untouched scope stays the scope", async () => {
    const { user, onSave, onClose, ctx: c } = open();
    await row("Variables");
    await user.click(screen.getByTestId("study-setup-cards-save"));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ concepts: null, examId: "e1" }));
    expect(onClose).toHaveBeenCalled();
    expect(c.onNavigate).not.toHaveBeenCalled();
  });

  it("cannot start with nothing ticked", async () => {
    const { user } = open();
    await row("Variables");
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(foot()).toBe("Pick at least one concept to practice.");
    expect(screen.getByTestId("study-setup-cards-start")).toBeDisabled();
  });

  it("a set chip loads the set; naming the pick saves it as one", async () => {
    vi.mocked(createFlashcardSet).mockImplementation(async (_u, set) => ({ set: { ...SET, id: "s9", ...set, exam_id: set.exam_id ?? null } as FlashcardSet }));
    const { user } = open();
    const chip = await screen.findByTestId("study-setup-cards-set-s2");
    expect(chip).toHaveTextContent("Pointers only · 1");
    await user.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(await row("Pointers")).toHaveAttribute("aria-checked", "true");
    expect(await row("Variables")).toHaveAttribute("aria-checked", "false");
    // A loaded set that changed: update it, or save a copy.
    await user.click(await row("Variables"));
    expect(screen.getByRole("button", { name: "Update set" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Save as new" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Save as new" }));
    await waitFor(() => expect(createFlashcardSet).toHaveBeenCalledWith("u1", expect.objectContaining({ name: "Pointers only", concepts: ["Pointers", "Variables"], course_id: "c1" })));
  });

  it("'All of' ticks the concepts that have cards, so it writes none", async () => {
    const { user } = open();
    await user.click(await screen.findByTestId("study-setup-cards-set-auto:all"));
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "false");
    expect(foot()).toMatch(/ready now$/);
  });

  it("describing a set ticks what the server matched, and says when nothing did", async () => {
    vi.mocked(suggestFlashcardSet)
      .mockResolvedValueOnce({ name: "Sorting drill", concepts: [{ name: "sorting", course_id: "c1", source: "named", confidence: 1 }], considered: 4, backend: "function" })
      .mockResolvedValueOnce({ name: "", concepts: [], considered: 4, backend: "function" });
    const { user } = open();
    await row("Variables");
    const field = screen.getByRole("textbox", { name: "Describe a set" });
    await user.type(field, "sorting please");
    await user.click(screen.getByRole("button", { name: "Sort it" }));
    await waitFor(() => expect(screen.getByTestId("study-setup-cards-note")).toHaveTextContent("Sorted 1 of 4 concepts"));
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "true");
    expect(await row("Variables")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByLabelText("Set name")).toHaveValue("Sorting drill");
    await user.clear(field);
    await user.type(field, "nothing here");
    await user.click(screen.getByRole("button", { name: "Sort it" }));
    await waitFor(() => expect(screen.getByTestId("study-setup-cards-note")).toHaveTextContent("Nothing on this course's map matched"));
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "true");
  });

  it("offers nothing over a card list it could not read", async () => {
    vi.mocked(getFlashcards).mockRejectedValue(new Error("down"));
    open();
    expect(await screen.findByText("Couldn't load your flashcards")).toBeInTheDocument();
    expect(screen.getByTestId("study-setup-cards-start")).toBeDisabled();
    expect(screen.getByTestId("study-setup-cards-save")).toBeDisabled();
  });
});

describe("cardsSetup on the hub's bar", () => {
  /** The hub's own reads, as the bar finds them in the read cache. */
  async function hubReads() {
    prefetchReads([reads.graph("u1", ""), reads.flashcards("u1", ""), reads.courses("u1")]);
    await waitFor(() => expect(getFlashcards).toHaveBeenCalled());
    await act(() => new Promise(resolve => setTimeout(resolve, 0)));
  }

  it("the bar's line and Start read the hub's reads", async () => {
    await hubReads();
    const c = ctx();
    expect(cardsSetup.summary(CARDS_DEFAULTS, c)).toBe("Midterm 1 · 3 cards");
    const rows = cardsSetup.rows(CARDS_DEFAULTS, c);
    expect(rows.first.kind === "choice" && rows.first.value).toBe("shuffled");
    const perConcept = rows.second[0];
    expect(perConcept.kind === "choice" && perConcept.choices?.map(x => x.label)).toEqual(["3", "5", "10"]);
    expect(perConcept.kind === "choice" && perConcept.pick(CARDS_DEFAULTS, "10").perConcept).toBe(10);
    expect(rows.first.kind === "choice" && rows.first.pick(CARDS_DEFAULTS, "ordered").shuffle).toBe(false);
    expect(cardsSetup.startLabel(CARDS_DEFAULTS, c)).toBe("Start flashcards");
    const { result } = renderHook(() => cardsSetup.useStart(CARDS_DEFAULTS, c));
    act(() => result.current.start());
    expect(c.onNavigate).toHaveBeenCalledWith("/flashcards?course=c1&concepts=Variables%7CRecursion&start=1");
    expect(result.current.error).toBeNull();
  });

  it("Start says why instead of opening on nothing", async () => {
    await hubReads();
    const c = ctx({ scopeConceptIds: ["n3"] });
    const settings = { ...CARDS_DEFAULTS, onlyDue: true };
    const { result } = renderHook(() => cardsSetup.useStart(settings, c));
    act(() => result.current.start());
    expect(c.onNavigate).not.toHaveBeenCalled();
    expect(result.current.error).toBe("Nothing in this selection is due right now.");
    expect(within(document.body).queryByRole("dialog")).toBeNull();
  });

  it("normalizes what was kept", () => {
    expect(cardsSetup.normalize({ concepts: ["A"], perConcept: 3 }, ctx())).toMatchObject({ concepts: ["A"], perConcept: 3 });
    expect(cardsSetup.normalize("junk", ctx())).toBeNull();
    expect(cardsSetup.defaults(ctx())).toEqual(CARDS_DEFAULTS);
    expect(cardsSetup.Dialog).toBe(CardsSetupDialog);
  });
});
