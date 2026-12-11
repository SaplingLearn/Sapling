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
import crisisFixture from "@/test-utils/crisisSupport.json";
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
const picked = () => screen.getByTestId("study-setup-cards-picked").textContent;

describe("the Flashcard options dialog", () => {
  it("opens on the hub's pick, says where it starts from, and its footer follows the ticks", async () => {
    const { user } = open();
    expect(screen.getByTestId("study-setup-cards")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Flashcard options" })).toBeInTheDocument();
    expect(screen.getByTestId("study-setup-cards-from")).toHaveTextContent("Starts from Midterm 1, as picked on the Study page");
    expect(await row("Variables")).toHaveAttribute("aria-checked", "true");
    expect(await row("Recursion")).toHaveAttribute("aria-checked", "true");
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "false");
    expect(await row("Variables")).toHaveTextContent("2 cards · 1 to review");
    expect(await row("Sorting")).toHaveTextContent("No cards yet");
    expect(picked()).toBe("2 of 5 picked");
    expect(foot()).toBe("3 cards · ready now");
    // A concept with no cards: the bar's new cards per concept get written first.
    await user.click(await row("Sorting"));
    expect(picked()).toBe("3 of 5 picked");
    expect(foot()).toBe("8 cards · 5 new ones get written first");
    // A whole unit at once.
    const unit = screen.getByRole("checkbox", { name: "Select all of Your own" });
    expect(unit).toHaveAttribute("aria-checked", "false");
    await user.click(unit);
    expect(await row("CS Basics")).toHaveAttribute("aria-checked", "true");
  });

  it("sets only what the cards cover: no order, no new cards per concept, no 'only what's due'", async () => {
    const { user } = open({ ...CARDS_DEFAULTS, perConcept: 3 });
    await user.click(await row("Sorting"));
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/only what's due/i)).toBeNull();
    expect(screen.queryByText(/shuffle/i)).toBeNull();
    // The bar's 3 per concept is what the footer counts.
    expect(foot()).toBe("6 cards · 3 new ones get written first");
  });

  it("says it starts from the whole course when the hub picked no exam", async () => {
    open(CARDS_DEFAULTS, ctx({ exam: null, scopeConceptIds: ["n1", "n2", "n3", "n4"] }));
    expect(screen.getByTestId("study-setup-cards-from")).toHaveTextContent("Starts from all of CS101, as picked on the Study page");
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "true");
  });

  it("Select all ticks every concept; Clear empties the pick, and the footer says why nothing can start", async () => {
    const { user } = open();
    await row("Variables");
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(picked()).toBe("5 of 5 picked");
    for (const name of ["Variables", "Recursion", "Sorting", "Pointers", "CS Basics"]) expect(await row(name)).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("button", { name: "Select all" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(picked()).toBe("0 of 5 picked");
    expect(foot()).toBe("Pick at least one concept to practice.");
    expect(screen.getByTestId("study-setup-cards-foot")).toHaveClass("text-warn");
    expect(screen.getByTestId("study-setup-cards-start")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Clear" })).toBeDisabled();
  });

  it("Start keeps the pick with the bar's order and leaves for the page's starting link", async () => {
    const { user, onSave, onClose, ctx: c } = open({ ...CARDS_DEFAULTS, shuffle: false });
    await user.click(await row("Sorting"));
    await user.click(screen.getByTestId("study-setup-cards-start"));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ concepts: ["Sorting", "Variables", "Recursion"], shuffle: false, perConcept: 5 }));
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

  it("a set chip loads the set: ticks its concepts and fills the name; a changed set updates or saves as new", async () => {
    vi.mocked(createFlashcardSet).mockImplementation(async (_u, set) => ({ set: { ...SET, id: "s9", ...set, exam_id: set.exam_id ?? null } as FlashcardSet }));
    const { user } = open();
    expect(await screen.findByText("Load one to review it or change it")).toBeInTheDocument();
    const chip = await screen.findByTestId("study-setup-cards-set-s2");
    expect(chip).toHaveTextContent("Pointers only · 1 card");
    expect(screen.queryByTestId("study-setup-cards-set-auto:all")).toBeNull();
    await user.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(await row("Pointers")).toHaveAttribute("aria-checked", "true");
    expect(await row("Variables")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByLabelText("Set name")).toHaveValue("Pointers only");
    expect(foot()).toBe("1 card · ready now");
    await user.click(await row("Variables"));
    expect(screen.getByRole("button", { name: "Update set" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Save as new" }));
    await waitFor(() => expect(createFlashcardSet).toHaveBeenCalledWith("u1", expect.objectContaining({ name: "Pointers only", concepts: ["Pointers", "Variables"], course_id: "c1" })));
  });

  it("naming the pick saves it as a set", async () => {
    vi.mocked(createFlashcardSet).mockImplementation(async (_u, set) => ({ set: { ...SET, id: "s9", ...set, exam_id: set.exam_id ?? null } as FlashcardSet }));
    const { user } = open();
    await row("Variables");
    const note = screen.getByTestId("study-setup-cards-name-note");
    expect(note).toHaveTextContent("Name it to save it as a set.");
    const saveSet = screen.getByRole("button", { name: "Save as a set" });
    expect(saveSet).toBeDisabled();
    await user.type(screen.getByLabelText("Set name"), "Midterm mix");
    expect(note).toHaveTextContent("Saved sets show on the Flashcards page and here.");
    await user.click(saveSet);
    await waitFor(() => expect(createFlashcardSet).toHaveBeenCalledWith("u1", expect.objectContaining({
      name: "Midterm mix", concepts: ["Variables", "Recursion"], course_id: "c1", options: { only_due: false, shuffle: true },
    })));
    expect(await screen.findByText('Saved "Midterm mix".')).toBeInTheDocument();
  });

  it("'only what's due' is never applied: not from older settings, not from a loaded set", async () => {
    vi.mocked(listFlashcardSets).mockResolvedValue({ sets: [{ ...SET, id: "s3", name: "Due set", concepts: ["Variables", "Recursion"], options: { only_due: true, shuffle: true } }] });
    const { user, onSave, ctx: c } = open({ ...CARDS_DEFAULTS, onlyDue: true } as CardsSettings);
    await row("Variables");
    // Every card of the pick, not the 2 waiting for review.
    expect(foot()).toBe("3 cards · ready now");
    await user.click(await screen.findByTestId("study-setup-cards-set-s3"));
    expect(foot()).toBe("3 cards · ready now");
    await user.click(screen.getByTestId("study-setup-cards-start"));
    const kept = onSave.mock.calls[0][0] as Record<string, unknown>;
    expect(kept).not.toHaveProperty("onlyDue");
    expect(c.onNavigate).toHaveBeenCalledWith(expect.not.stringContaining("due=1"));
  });

  it("Sort it ticks what the server matched and says so, and says when nothing did", async () => {
    vi.mocked(suggestFlashcardSet)
      .mockResolvedValueOnce({ name: "Sorting drill", concepts: [{ name: "sorting", course_id: "c1", source: "named", confidence: 1 }], considered: 4, backend: "function" })
      .mockResolvedValueOnce({ name: "", concepts: [], considered: 4, backend: "function" });
    const { user } = open();
    await row("Variables");
    const field = screen.getByRole("textbox", { name: "Describe a set" });
    await user.type(field, "sorting please");
    await user.click(screen.getByRole("button", { name: "Sort it" }));
    await waitFor(() => expect(screen.getByTestId("study-setup-cards-note")).toHaveTextContent("Ticked 1 concept for “Sorting drill”."));
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "true");
    expect(await row("Variables")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByLabelText("Set name")).toHaveValue("Sorting drill");
    await user.clear(field);
    await user.type(field, "nothing here");
    await user.click(screen.getByRole("button", { name: "Sort it" }));
    await waitFor(() => expect(screen.getByTestId("study-setup-cards-note")).toHaveTextContent("Nothing on this course's map matched"));
    expect(await row("Sorting")).toHaveAttribute("aria-checked", "true");
  });

  it("a description the crisis screen answered shows the support card and ticks nothing", async () => {
    vi.mocked(suggestFlashcardSet).mockResolvedValueOnce({ name: "", concepts: [], considered: 0, backend: "function", crisis_support: crisisFixture } as never);
    const { user } = open();
    await row("Variables");
    await user.type(screen.getByRole("textbox", { name: "Describe a set" }), "something hard");
    await user.click(screen.getByRole("button", { name: "Sort it" }));
    expect(await screen.findByTestId("crisis-support-card")).toBeInTheDocument();
    expect(await row("Variables")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("study-setup-cards-note")).toHaveTextContent("");
  });

  it("offers nothing over a card list it could not read", async () => {
    vi.mocked(getFlashcards).mockRejectedValue(new Error("down"));
    open();
    expect(await screen.findByText("Couldn't load your flashcards")).toBeInTheDocument();
    expect(foot()).toBe("Your cards could not be read, so nothing can start yet.");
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

  it("a kept 'only what's due' no longer limits Start: a concept with no cards gets some written", async () => {
    await hubReads();
    const c = ctx({ scopeConceptIds: ["n3"] });
    const settings = cardsSetup.normalize({ onlyDue: true }, c)!;
    expect(cardsSetup.summary(settings, c)).toBe("Midterm 1 · 0 cards");
    const { result } = renderHook(() => cardsSetup.useStart(settings, c));
    act(() => result.current.start());
    expect(c.onNavigate).toHaveBeenCalledWith("/flashcards?course=c1&concepts=Sorting&start=1");
    expect(result.current.error).toBeNull();
    expect(within(document.body).queryByRole("dialog")).toBeNull();
  });

  it("normalizes what was kept", () => {
    expect(cardsSetup.normalize({ concepts: ["A"], perConcept: 3 }, ctx())).toMatchObject({ concepts: ["A"], perConcept: 3 });
    expect(cardsSetup.normalize("junk", ctx())).toBeNull();
    expect(cardsSetup.defaults(ctx())).toEqual(CARDS_DEFAULTS);
    expect(cardsSetup.Dialog).toBe(CardsSetupDialog);
  });
});
