// What the chat-first Tutor's artifacts pane can show (`tutor_chat`; map:
// docs/learning-loop/w8-tutor-chat-port-map.md). An artifact is a VIEW of
// something that already exists (the session's plan, the student's own
// flashcards, notes, study guides and quiz attempts, the course's materials),
// never a copy of it. The four lesson kinds (example, trace, diagram, sheet)
// are made on request by the backend's `tutor_artifact` writer (§13 A154,
// models/tutor_artifact.py is the other half of these shapes) and carry their
// stored id; the mistake log is the quiz's finished wrong answers.
import type { AttemptSummary } from "@/lib/quiz/types";
import type { GuideCard } from "@/lib/studyGuide/types";

export type ArtifactKind =
  | "plan" | "summary" | "map" | "material"
  | "flashcards" | "notes" | "guide" | "practice" | "mistakes" | "saved"
  | "example" | "trace" | "diagram" | "sheet";

/** One concept on the plan or the summary: its score now, and (summary) where it started. */
export type ConceptRow = { id: string; name: string; score: number | null; start?: number | null; state: "done" | "now" | "next" };
export type Card = { id: string; front: string; back: string; topic: string | null; lastRating: number | null };
export type Mistake = { id: string; concept: string; when: string; question: string; yours: string; right: string; why: string | null };
export type ExampleStep = { title: string; math: string; why: string };
/** One moment of a step-through: the line that runs, the stack after it, what it says. */
export type TraceStep = { line: number; frames: { call: string; state: "running" | "waiting" | "returned"; value?: string }[]; caption: string };
export type DiagramStep = { cells: { label: string; on: boolean }[]; caption: string };
export type ComparisonRow = { label: string; cells: string[]; emphasis?: boolean };

export type Artifact =
  | { kind: "plan"; id: "plan"; title: string; goal: string | null; rows: ConceptRow[]; ladder: boolean }
  | { kind: "summary"; id: "summary"; title: string; rows: ConceptRow[]; ladder: boolean }
  | { kind: "map"; id: "map"; title: string }
  | { kind: "material"; id: string; title: string; category: string | null }
  | { kind: "flashcards"; id: string; title: string; topic: string; cards: Card[] }
  | { kind: "notes"; id: string; title: string; noteId: string; summary: string | null; body: string; updatedAt: string }
  | { kind: "guide"; id: string; title: string; guide: GuideCard }
  | { kind: "practice"; id: string; title: string; attempts: AttemptSummary[] }
  | { kind: "mistakes"; id: string; title: string; items: Mistake[] }
  | { kind: "saved"; id: string; title: string; savedId: string; content: string; createdAt: string }
  /** The lesson kinds: `storedId` is their `tutor_artifacts` row (absent in fixtures). */
  | { kind: "example"; id: string; title: string; storedId?: string; problem: string; steps: ExampleStep[] }
  | { kind: "trace"; id: string; title: string; storedId?: string; code: string; steps: TraceStep[] }
  | { kind: "diagram"; id: string; title: string; storedId?: string; columns: string[]; rows: ComparisonRow[]; tracks: { label: string; steps: DiagramStep[] }[] }
  | { kind: "sheet"; id: string; title: string; storedId?: string; takeaways: string[]; columns: string[]; rows: ComparisonRow[]; traps: { title: string; fix: string }[] };

export type Tone = "info" | "err" | "accent" | "amber" | "plum";

/** Each kind's label and tile, as the study guide reader's blocks tone them. */
export const KIND: Record<ArtifactKind, { label: string; tone: Tone; glyph: string; line: string }> = {
  plan: { label: "Plan", tone: "accent", glyph: "M9 6h11M9 12h11M9 18h11M4 6h.5M4 12h.5M4 18h.5", line: "What this session covers, in order." },
  summary: { label: "Session summary", tone: "accent", glyph: "M5 12l5 5L20 7", line: "Where each concept started and where it is now." },
  map: { label: "Concept map", tone: "plum", glyph: "M6 5.5v3M18 7.5v3M12 16.5v3M7 7.5l10 1.5M7 8l4.5 9M17 10l-4 7", line: "Where today's concepts sit in the course." },
  material: { label: "Material", tone: "info", glyph: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6", line: "A file from the course." },
  flashcards: { label: "Flashcards", tone: "accent", glyph: "M4 7h13v13H4zM8 3h12v12", line: "Your cards on this topic. Ratings here count in Flashcards." },
  notes: { label: "Notes", tone: "info", glyph: "M5 4h13v16H5zM9 8h5M9 12h5", line: "Your notes for the course." },
  guide: { label: "Study guide", tone: "plum", glyph: "M5 4h13v16H5zM9 8h5M9 12h5", line: "Your study guide, opened in Study." },
  practice: { label: "Practice", tone: "plum", glyph: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z", line: "Your quiz practice on these concepts." },
  saved: { label: "Saved", tone: "info", glyph: "M7 4h10v16l-5-4-5 4z", line: "A tutor reply you saved." },
  mistakes: { label: "Mistake log", tone: "err", glyph: "M12 8v5M12 16.5v.5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z", line: "What you got wrong, the right answer, and why." },
  example: { label: "Worked example", tone: "amber", glyph: "M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z", line: "One problem solved a step at a time." },
  trace: { label: "Step-through", tone: "info", glyph: "M7 5l11 7-11 7z", line: "The code run one step at a time, with its call stack." },
  diagram: { label: "Diagram", tone: "info", glyph: "M4 5h16v14H4zM4 10h16M12 5v14", line: "A picture you can step through." },
  sheet: { label: "Cheat sheet", tone: "plum", glyph: "M4 5h16v14H4zM4 10h16M12 5v14", line: "One page with what to remember for the exam." },
};

/** The order the pane lists kinds in: the session's own first, then the course's. */
export const ORDER: ArtifactKind[] = ["plan", "summary", "flashcards", "practice", "mistakes", "example", "trace", "diagram", "sheet", "saved", "notes", "guide", "map", "material"];

export function sortArtifacts(list: readonly Artifact[]): Artifact[] {
  return [...list].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** A short line under an artifact's title in a list: what is in it. */
export function artifactMeta(a: Artifact): string {
  switch (a.kind) {
    case "plan": return `${a.rows.length} ${a.rows.length === 1 ? "concept" : "concepts"}`;
    case "summary": return `${a.rows.length} ${a.rows.length === 1 ? "concept" : "concepts"}`;
    case "flashcards": return `${a.cards.length} ${a.cards.length === 1 ? "card" : "cards"}`;
    case "practice": return `${a.attempts.length} ${a.attempts.length === 1 ? "quiz" : "quizzes"}`;
    case "mistakes": return `${a.items.length} ${a.items.length === 1 ? "miss" : "misses"}`;
    case "example": return `${a.steps.length} steps`;
    case "trace": return `${a.steps.length} steps`;
    case "guide": return a.guide.scope_label;
    case "notes": return a.summary ? "Summarised" : "Notes";
    case "saved": return "From a session";
    case "diagram": return `${a.tracks.length} ${a.tracks.length === 1 ? "track" : "tracks"}`;
    case "sheet": return `${a.takeaways.length} ${a.takeaways.length === 1 ? "takeaway" : "takeaways"}`;
    case "material": return a.category ?? "Course file";
    case "map": return "Today's concepts";
  }
}

/** The first words of an artifact, for its tile's preview. */
export function artifactPreview(a: Artifact): string {
  switch (a.kind) {
    case "plan":
    case "summary": return a.rows.map((r) => r.name).join(" · ");
    case "flashcards": return a.cards[0]?.front ?? "";
    case "notes": return (a.summary || a.body).slice(0, 160);
    case "saved": return a.content.slice(0, 160);
    case "guide": return a.guide.bars.map((b) => b.title).join(" · ");
    case "practice": return a.attempts.map((t) => t.concept_name).join(" · ");
    case "mistakes": return a.items[0]?.question ?? "";
    case "example": return a.problem;
    case "trace": return a.code.split("\n")[0] ?? "";
    case "diagram": return a.tracks.map((t) => t.label).join(" vs. ");
    case "sheet": return a.takeaways[0] ?? "";
    default: return KIND[a.kind].line;
  }
}
