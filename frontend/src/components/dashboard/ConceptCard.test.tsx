// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import type { GraphNode } from "@/lib/data";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("@/lib/api", () => ({
  addGraphNode: vi.fn(async () => ({ already_existed: false })),
  deleteGraphNode: vi.fn(async () => ({})),
  getSessions: vi.fn(async () => ({ sessions: [] })),
}));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn(async () => ({ attempts: [] })) }));
vi.mock("@/lib/quizV2/api", () => ({ fetchQuizV2History: vi.fn(async () => ({ sessions: [] })) }));

import { addGraphNode, deleteGraphNode, getSessions } from "@/lib/api";
import { listAttempts } from "@/lib/quiz/api";
import { fetchQuizV2History } from "@/lib/quizV2/api";
import { ConceptCard, dashboardConceptHref, type ConceptCardState } from "./ConceptCard";
import { useConceptHistory } from "../graph/concept/useConceptActions";

/** The card with its page's history, as DashboardStage hands it one. */
function Card(props: Omit<React.ComponentProps<typeof ConceptCard>, "history">) {
  const history = useConceptHistory(props.userId);
  return <ConceptCard {...props} history={history} />;
}

const node = (id: string, name: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id, name, subject: "Linear Algebra", color: "#e0614a", mastery_tier: "learning", mastery_score: 0.5, course_id: "c2", ...extra,
});
const MATRICES = node("m1", "Matrices");
const ROOT = node("subject_root__c2", "MATH210", { is_subject_root: true, course_id: undefined });

/** The stage's drawn node the card anchors to. */
function DrawnNode({ id }: { id: string }) {
  return (
    <div data-testid="dashboard-stage">
      <svg>
        <g data-testid="graph-node" data-node-id={id}>
          <circle data-testid="graph-node-circle" r={8} />
        </g>
      </svg>
    </div>
  );
}

function renderCard(n: GraphNode, state: ConceptCardState, opts: { onClose?: () => void; reload?: () => void; navigate?: (href: string) => void } = {}) {
  const onClose = opts.onClose ?? vi.fn();
  const reload = opts.reload ?? vi.fn();
  const utils = render(
    <>
      <DrawnNode id={n.id} />
      <Card node={n} state={state} mastery={0.5} userId="u1" reload={reload} onClose={onClose} navigate={opts.navigate} />
    </>,
  );
  return { ...utils, onClose, reload };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("ConceptCard", () => {
  it("reads its status as Study and Graph Mode do, with what it needs first and unlocks", () => {
    render(
      <>
        <DrawnNode id={MATRICES.id} />
        <Card
          node={MATRICES} state="peek" mastery={0.5} userId="u1" reload={vi.fn()} onClose={vi.fn()}
          facts={{ stage: "fading", needs: 2, unlocks: 0 }}
        />
      </>,
    );
    expect(screen.getByTestId("stage-concept-card-status").textContent).toMatch(/^Fading · /);
    // Only the side that has any: nothing it unlocks yet.
    expect(screen.getByTestId("stage-concept-card-links").textContent).toBe("Needed first 2");
  });

  it("without facts keeps the server tier, and a course root says Course", () => {
    renderCard(MATRICES, "peek");
    expect(screen.getByTestId("stage-concept-card-status").textContent).toMatch(/^Learning · /);
    expect(screen.queryByTestId("stage-concept-card-links")).toBeNull();
  });

  it("draws nothing until its node is on the stage", () => {
    render(<Card node={MATRICES} state="peek" mastery={0.5} userId="u1" reload={vi.fn()} onClose={vi.fn()} />);
    expect(screen.queryByTestId("stage-concept-card")).toBeNull();
  });

  it("peeks: the head only (course, name, mastery, tier, last studied), out of the way, with no history fetched", () => {
    renderCard(MATRICES, "peek");
    const card = screen.getByTestId("stage-concept-card");
    expect(card).toHaveAttribute("data-card-state", "peek");
    expect(card.className).toContain("pointer-events-none");
    expect(screen.getByRole("heading", { name: "Matrices" })).toBeInTheDocument();
    expect(card).toHaveTextContent("Linear Algebra");
    expect(card).toHaveTextContent("50%");
    expect(card).toHaveTextContent("Learning · Not studied yet");
    // The rest is there, folded away and out of reach.
    expect(screen.getByTestId("stage-concept-card-more").className).toContain("grid-rows-[0fr]");
    expect(screen.getByTestId("stage-concept-card-more").firstElementChild).toHaveAttribute("inert");
    expect(listAttempts).not.toHaveBeenCalled();
    expect(fetchQuizV2History).not.toHaveBeenCalled();
  });

  it("opens in place: the same card grows its actions and history, and loads them", async () => {
    const { rerender } = renderCard(MATRICES, "peek");
    const card = screen.getByTestId("stage-concept-card");
    rerender(
      <>
        <DrawnNode id={MATRICES.id} />
        <Card node={MATRICES} state="open" mastery={0.5} userId="u1" reload={vi.fn()} onClose={vi.fn()} />
      </>,
    );
    // The same element, now open.
    expect(screen.getByTestId("stage-concept-card")).toBe(card);
    expect(card).toHaveAttribute("data-card-state", "open");
    expect(card.className).not.toContain("pointer-events-none");
    expect(screen.getByTestId("stage-concept-card-more").className).toContain("grid-rows-[1fr]");
    expect(screen.getByTestId("stage-concept-card-more").firstElementChild).not.toHaveAttribute("inert");
    await waitFor(() => expect(listAttempts).toHaveBeenCalledTimes(1));
    expect(getSessions).toHaveBeenCalledWith("u1", 50);
    expect(await screen.findByText("None yet")).toBeInTheDocument();
  });

  it("takes the keyboard into the card once open (never on a peek)", async () => {
    vi.useFakeTimers();
    try {
      renderCard(MATRICES, "open");
      act(() => vi.runOnlyPendingTimers());
      expect(document.activeElement).toBe(screen.getByTestId("stage-concept-card"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("Learn goes to the tutor; Quiz comes back to the dashboard on this concept", () => {
    renderCard(MATRICES, "open");
    fireEvent.click(screen.getByRole("button", { name: /^Quiz/ }));
    const href = new URL(push.mock.calls[0][0], "http://x");
    expect(href.searchParams.get("concept")).toBe("m1");
    expect(href.searchParams.get("from")).toBe("dashboard");
    expect(href.searchParams.get("return")).toBe(dashboardConceptHref("m1"));
    fireEvent.click(screen.getByRole("button", { name: /^Learn/ }));
    expect(push.mock.calls[1][0]).toMatch(/^\/learn/);
  });

  it("a recording's card tells the recording where a study action goes, and never routes", () => {
    const navigate = vi.fn();
    renderCard(MATRICES, "open", { navigate });
    fireEvent.click(screen.getByRole("button", { name: /^Learn/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Quiz/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Cards/ }));
    expect(navigate.mock.calls.map(([href]) => href.split("?")[0])).toEqual(["/learn", "/quiz", "/flashcards"]);
    expect(push).not.toHaveBeenCalled();
  });

  it("closes with its close button and with Escape", () => {
    const { onClose } = renderCard(MATRICES, "open");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("Escape in the bar's search is the search's: the card it opened stays", () => {
    const { onClose } = renderCard(MATRICES, "open");
    render(<div data-testid="stage-search"><input data-testid="search" /></div>);
    fireEvent.keyDown(screen.getByTestId("search"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("the page's history is read once, however many cards open; a course's card reads it too", async () => {
    function Page({ n }: { n: GraphNode }) {
      const history = useConceptHistory("u1");
      return (
        <>
          <DrawnNode id={n.id} />
          <ConceptCard key={n.id} node={n} state="open" mastery={0.5} userId="u1" reload={vi.fn()} onClose={vi.fn()} history={history} />
        </>
      );
    }
    const { rerender } = render(<Page n={ROOT} />);
    await waitFor(() => expect(getSessions).toHaveBeenCalledTimes(1));
    rerender(<Page n={MATRICES} />);
    await screen.findByText("None yet");
    expect(listAttempts).toHaveBeenCalledTimes(1);
    expect(fetchQuizV2History).toHaveBeenCalledTimes(1);
    expect(getSessions).toHaveBeenCalledTimes(1);
  });

  describe("recent quizzes", () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    /** The Tutor's quiz on Matrices: 6 of 10, mastery up 5 points. */
    const attempts = () => ({
      total: 1, limit: 100, offset: 0,
      attempts: [{
        quiz_id: "a1", status: "completed", concept_node_id: "m1", concept_name: "Matrices", course_id: "c2",
        score: 6, total: 10, difficulty: "medium", mastery_before: 0.4, mastery_after: 0.45, p_delta: 0.05,
        created_at: ago(3), completed_at: ago(3),
      }],
    });
    /** A quiz from the Quiz page on two concepts; 2 of 3 on Matrices. */
    const sessions = () => ({ sessions: [{
      id: "qs_1", course_id: "c2", completed_at: ago(1), questions: 5, answered: 4, correct: 3,
      concepts: [
        { concept_id: "m1", name: "Matrices", before: 0.42, after: 0.56, answered: 3, correct: 2 },
        { concept_id: "v1", name: "Vectors", before: 0.5, after: 0.5, answered: 1, correct: 1 },
      ],
    }] });
    const rows = () => screen.getAllByTestId(/^stage-concept-card-quiz-/).map((li) => [li.getAttribute("data-testid"), li.textContent]);

    it("lists both quizzes' on this concept, newest first, each with its own score and mastery move", async () => {
      vi.mocked(listAttempts).mockResolvedValueOnce(attempts() as never);
      vi.mocked(fetchQuizV2History).mockResolvedValueOnce(sessions());
      renderCard(MATRICES, "open");
      await screen.findByTestId("stage-concept-card-quiz-qs_1");
      expect(fetchQuizV2History).toHaveBeenCalledWith("u1", { limit: 50 });
      expect(rows()).toEqual([
        // The session's answers ON Matrices, not its whole score.
        ["stage-concept-card-quiz-qs_1", "yesterday2/3 · +14%"],
        ["stage-concept-card-quiz-a1", "3 days ago6/10 · +5%"],
      ]);
      // A row is not a link: the card lists them, as it always has.
      expect(screen.getByTestId("stage-concept-card-quizzes").querySelector("a")).toBeNull();
    });

    it("a session that recorded no move or no answers says so with a dash", async () => {
      vi.mocked(fetchQuizV2History).mockResolvedValueOnce({ sessions: [{
        id: "qs_old", course_id: "c2", completed_at: ago(1), questions: null, answered: null, correct: null,
        concepts: [{ concept_id: "m1", name: "Matrices", before: 0, after: 0, answered: null, correct: null }],
      }] });
      renderCard(MATRICES, "open");
      expect(await screen.findByTestId("stage-concept-card-quiz-qs_old")).toHaveTextContent("yesterday—/— · —");
    });

    it("says Loading until both reads settle, and one that fails leaves the other's rows", async () => {
      let settle: (page: never) => void = () => {};
      vi.mocked(listAttempts).mockReturnValueOnce(new Promise((res) => { settle = res; }));
      vi.mocked(fetchQuizV2History).mockRejectedValueOnce(new Error("history down"));
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        renderCard(MATRICES, "open");
        await waitFor(() => expect(error).toHaveBeenCalledWith("concept quiz v2 history load failed", expect.anything()));
        expect(screen.getByTestId("stage-concept-card-quizzes")).toHaveTextContent("Loading…");
        await act(async () => settle(attempts() as never));
        expect(rows()).toEqual([["stage-concept-card-quiz-a1", "3 days ago6/10 · +5%"]]);
      } finally {
        error.mockRestore();
      }
    });

    it("the older quiz's history failing leaves the Quiz page's rows", async () => {
      vi.mocked(listAttempts).mockRejectedValueOnce(new Error("attempts down"));
      vi.mocked(fetchQuizV2History).mockResolvedValueOnce(sessions());
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      try {
        renderCard(MATRICES, "open");
        await screen.findByTestId("stage-concept-card-quiz-qs_1");
        expect(rows()).toEqual([["stage-concept-card-quiz-qs_1", "yesterday2/3 · +14%"]]);
      } finally {
        error.mockRestore();
      }
    });
  });

  it("a peek ignores Escape (only the pointer leaving ends it)", () => {
    const { onClose } = renderCard(MATRICES, "peek");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("adds a related concept, linked to this one; Escape leaves the half-typed name first", async () => {
    const { onClose, reload } = renderCard(MATRICES, "open");
    fireEvent.click(screen.getByTestId("graph-add-concept"));
    fireEvent.keyDown(screen.getByTestId("graph-add-concept-input"), { key: "Escape" });
    expect(screen.queryByTestId("graph-add-concept-input")).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("graph-add-concept"));
    fireEvent.change(screen.getByTestId("graph-add-concept-input"), { target: { value: "Determinants" } });
    fireEvent.click(screen.getByTestId("graph-add-concept-submit"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(addGraphNode).toHaveBeenCalledWith("u1", { concept_name: "Determinants", course_id: "c2", anchor_node_id: "m1" });
  });

  it("a course's card adds to that course, and offers no Delete or quiz history", async () => {
    renderCard(ROOT, "open");
    expect(screen.getByTestId("stage-concept-card")).toHaveTextContent("Course · Average mastery");
    expect(screen.queryByTestId("stage-concept-delete")).toBeNull();
    expect(screen.queryByTestId("stage-concept-card-quizzes")).toBeNull();
    fireEvent.click(screen.getByTestId("graph-add-concept"));
    fireEvent.change(screen.getByTestId("graph-add-concept-input"), { target: { value: "Rank" } });
    fireEvent.click(screen.getByTestId("graph-add-concept-submit"));
    await waitFor(() => expect(addGraphNode).toHaveBeenCalledWith("u1", { concept_name: "Rank", course_id: "c2", anchor_node_id: undefined }));
  });

  it("deletes on a second press, then closes", async () => {
    const { onClose, reload } = renderCard(MATRICES, "open");
    const del = screen.getByTestId("stage-concept-delete");
    fireEvent.click(del);
    expect(del).toHaveTextContent("Click again to delete");
    fireEvent.click(del);
    await waitFor(() => expect(deleteGraphNode).toHaveBeenCalledWith("u1", "m1"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(reload).toHaveBeenCalled();
  });
  it("a press on a node never closes it (the graph opens that node), nor does focus wandering off; a press elsewhere does", async () => {
    const { onClose } = renderCard(MATRICES, "open");
    // Radix starts listening for outside presses a tick after it mounts.
    await new Promise((r) => setTimeout(r, 0));
    fireEvent.pointerDown(screen.getByTestId("graph-node-circle"));
    fireEvent.click(screen.getByTestId("graph-node-circle"));
    fireEvent.focusIn(document.body);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
