// What the chat-first Tutor's artifacts pane can show (map:
// docs/learning-loop/w8-tutor-chat-port-map.md). An artifact is a VIEW of
// something that already exists (the session's plan, the student's own
// flashcards, notes, study guides and quiz attempts, the course's materials),
// never a copy of it. The four lesson kinds (example, trace, diagram, sheet)
// are made on request by the backend's `tutor_artifact` writer (§13 A154,
// models/tutor_artifact.py is the other half of these shapes) and carry their
// stored id; the mistake log is the quiz's finished wrong answers.
// Flashcards, a study guide and practice are REFERENCES to the real feature
// (the deck's cards as Flashcards reads them, the guide's id, the concepts to
// practise): the pane mounts that feature, which loads and saves its own data.
// What else they carry is only what a tile shows before one is opened.
import type { Card } from "@/components/flashcards/home/flashcardsModel";
import type { AttemptSummary } from "@/lib/quiz/types";
import type { GuideCard } from "@/lib/studyGuide/types";

export type ArtifactKind =
  | "plan" | "summary" | "map" | "material"
  | "flashcards" | "notes" | "guide" | "practice" | "mistakes"
  | "example" | "trace" | "diagram" | "sheet";

/** One concept on the plan or the summary: its score now, and (summary) where it started. */
export type ConceptRow = { id: string; name: string; score: number | null; start?: number | null;
  /** done: passed with a graded answer this session; skipped: passed without one. */
  state: "done" | "now" | "next" | "skipped" };
export type Mistake = { id: string; concept: string; when: string; question: string; yours: string; right: string; why: string | null; source?: "quiz" | "tutor" | "session" | null };
/** The session summary's readouts (backend `/loop/close` `stats`). */
export type SummaryStats = { graded: number; firstTime: number; hints: number };
/** A line of code's tag ("base case"), keyed by its 0-based line. */
export type LineTags = Record<string, string>;
export type ExampleStep = { title: string; math: string; why: string };
/** One moment of a step-through: the line that runs, the stack after it, what it says. */
export type TraceStep = { line: number; frames: { call: string; state: "running" | "waiting" | "returned"; value?: string }[]; caption: string };
export type DiagramStep = { cells: { label: string; on: boolean }[]; caption: string };
export type ComparisonRow = { label: string; cells: string[]; emphasis?: boolean };

export type Artifact =
  | { kind: "plan"; id: "plan"; title: string; goal: string | null; rows: ConceptRow[]; ladder: boolean }
  | { kind: "summary"; id: "summary"; title: string; rows: ConceptRow[]; ladder: boolean; stats?: SummaryStats | null; nextTime?: string | null; recap?: string | null }
  | { kind: "map"; id: "map"; title: string }
  | { kind: "material"; id: string; title: string; category: string | null; pages?: number | null;
      /** What the file covers (the upload's summary and concept notes), when read. */
      summary?: string | null; concepts?: { name: string; description?: string | null }[] | null }
  /** One Flashcards deck (a topic's cards), reviewed in the real Review. */
  | { kind: "flashcards"; id: string; title: string; topic: string; cards: Card[] }
  | { kind: "notes"; id: string; title: string; noteId: string; summary: string | null; body: string; updatedAt: string }
  /** A study guide, opened by `guideId` in the real reader; `card` is the
   *  Study list's row, for the tile. */
  | { kind: "guide"; id: string; title: string; guideId: string; card: GuideCard }
  /** A quiz run on `conceptIds` (the session's plan; empty: nothing to run),
   *  and the course's earlier attempts. */
  | { kind: "practice"; id: string; title: string; conceptIds: string[]; attempts: AttemptSummary[] }
  | { kind: "mistakes"; id: string; title: string; items: Mistake[] }
  /** The lesson kinds: `storedId` is their `tutor_artifacts` row and `topic`
   *  what it was made on (the block's short title); both absent in fixtures. */
  | { kind: "example"; id: string; title: string; storedId?: string; topic?: string; sessionId?: string | null; problem: string; steps: ExampleStep[]; result?: string | null }
  | { kind: "trace"; id: string; title: string; storedId?: string; topic?: string; sessionId?: string | null; code: string; steps: TraceStep[]; tags?: LineTags }
  | { kind: "diagram"; id: string; title: string; storedId?: string; topic?: string; sessionId?: string | null; columns: string[]; rows: ComparisonRow[]; tracks: { label: string; steps: DiagramStep[] }[] }
  | { kind: "sheet"; id: string; title: string; storedId?: string; topic?: string; sessionId?: string | null; takeaways: string[]; columns: string[]; rows: ComparisonRow[]; traps: { title: string; fix: string }[]; template?: { title: string; code: string; tags?: LineTags } | null };

export type Tone = "info" | "err" | "accent" | "amber" | "plum";

/** Each kind's name, its block tile (tone + icon) and the line the design
 *  gives it (Artifacts.dc.html's gallery: "Question and answer cards, …"). */
export const KIND: Record<ArtifactKind, { label: string; tone: Tone; icon: string; line: string }> = {
  plan: { label: "Plan", tone: "accent", icon: "art-plan", line: "What the session will cover, in order. Clov makes it after the check-in." },
  summary: { label: "Session summary", tone: "accent", icon: "art-check", line: "Made at wrap-up: what moved, and one thing to try next time." },
  map: { label: "Concept map", tone: "plum", icon: "art-map", line: "Where this session’s concepts sit in the course." },
  material: { label: "Material", tone: "info", icon: "art-doc", line: "A file from the course, with what Clov has used from it." },
  flashcards: { label: "Flashcards", tone: "accent", icon: "art-cards", line: "Question and answer cards, kept in your Flashcards." },
  notes: { label: "Notes", tone: "info", icon: "art-notes", line: "A write-up of the idea that you can keep and reshape." },
  guide: { label: "Study guide", tone: "plum", icon: "art-notes", line: "Your guide from Study, opened beside the chat. Same guide, same progress." },
  practice: { label: "Practice set", tone: "plum", icon: "art-bulb", line: "Questions with the why after each one, saved to Quiz." },
  mistakes: { label: "Mistake log", tone: "err", icon: "art-alert", line: "What you got wrong, the right answer, and why." },
  example: { label: "Worked example", tone: "amber", icon: "art-bulb", line: "One problem solved a step at a time." },
  trace: { label: "Step-through", tone: "info", icon: "art-play", line: "Run the code one step at a time and watch the call stack." },
  diagram: { label: "Diagram", tone: "info", icon: "art-play", line: "A picture you can step through." },
  sheet: { label: "Cheat sheet", tone: "plum", icon: "art-table", line: "One page with what to remember for the exam." },
};

/** The line under a title in a gallery: the kind, unless the title already
 *  says it ("Recursion flashcards" needs no "Flashcards" under it). */
export function leanKind(title: string, kind: string): string {
  const parts = kind.split(" \u00b7 ");
  const first = (parts[0] ?? "").toLowerCase().split(" ")[0] ?? "";
  if (first && title.toLowerCase().includes(first.replace(/s$/, ""))) parts.shift();
  const out = parts.join(" \u00b7 ");
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** The order the pane lists kinds in: the session's own first, then the course's. */
export const ORDER: ArtifactKind[] = ["plan", "summary", "flashcards", "practice", "mistakes", "example", "trace", "diagram", "sheet", "notes", "guide", "map", "material"];

/** The session's own: its plan, summary and map, and what was made in it.
 *  Everything else in the pane is the course's (the student's decks, notes,
 *  guides, quizzes and files), there before the session and after it. */
export function isSessionArtifact(a: Artifact, sessionId: string | null): boolean {
  if (a.kind === "plan" || a.kind === "summary" || a.kind === "map") return true;
  return !!sessionId && "sessionId" in a && a.sessionId === sessionId;
}

export function sortArtifacts(list: readonly Artifact[]): Artifact[] {
  return [...list].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
}

/** `n` artifacts for a row of previews: one of each kind first (in ORDER), then
 *  the rest in order, so a course with fifteen decks still shows its notes,
 *  guide, practice and lessons rather than six decks (owner, 2026-12-01). */
export function varietyFirst(list: readonly Artifact[], n: number): Artifact[] {
  const sorted = sortArtifacts(list);
  const seen = new Set<ArtifactKind>();
  const first: Artifact[] = [];
  const rest: Artifact[] = [];
  for (const a of sorted) {
    if (seen.has(a.kind)) rest.push(a);
    else { seen.add(a.kind); first.push(a); }
  }
  return [...first, ...rest].slice(0, n);
}

/** A short line under an artifact's title in a list: what is in it. */
export function artifactMeta(a: Artifact): string {
  switch (a.kind) {
    case "plan": return `${a.rows.length} ${a.rows.length === 1 ? "concept" : "concepts"}`;
    case "summary": return `${a.rows.length} ${a.rows.length === 1 ? "concept" : "concepts"}`;
    case "flashcards": return `${a.cards.length} ${a.cards.length === 1 ? "card" : "cards"}`;
    case "practice": return a.conceptIds.length > 0
      ? `${a.conceptIds.length} ${a.conceptIds.length === 1 ? "concept" : "concepts"}`
      : `${a.attempts.length} ${a.attempts.length === 1 ? "quiz" : "quizzes"}`;
    case "mistakes": return `${a.items.length} ${a.items.length === 1 ? "miss" : "misses"}`;
    case "example": return `${a.steps.length} steps`;
    case "trace": return `${a.steps.length} steps`;
    case "guide": return a.card.scope_label;
    case "notes": return a.summary ? "Summarised" : "Notes";
    case "diagram": return `${a.tracks.length} ${a.tracks.length === 1 ? "track" : "tracks"}`;
    case "sheet": return `${a.takeaways.length} ${a.takeaways.length === 1 ? "takeaway" : "takeaways"}`;
    case "material": return a.category ?? "Course file";
    case "map": return "Today's concepts";
  }
}
