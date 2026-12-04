/**
 * "How to answer" — one preview per question type (Phase 3 step 4; spec §9.2).
 *
 * The `?` button on a question opens a small animation showing how this type
 * is answered. Twenty-six types is a lot of ways to answer a question, and a
 * student meeting `position` or `manip` for the first time should not have to
 * work out the interaction while also doing the thinking.
 *
 * **Shape, not pixels.** Each type declares a SCENE — a handful of generic
 * interactions (pick one, drag these, type a number) — plus a caption. The
 * scene vocabulary is deliberately small and shared: a `label` and a `sort`
 * are both "drag these onto those", and building twenty-six bespoke
 * animations would be twenty-six things to keep in step with twenty-six
 * renderers.
 *
 * **The captions come from §4.** Each is the type's own answering rule in a
 * sentence — what counts as answered, and where partial credit comes from
 * when there is any — so a student reads the same rule the grader applies.
 *
 * Reconcile against the design handoff's `qtype-previews.js` when that file
 * is exported (see `extra/README-reference.md` in the kit): the spec is
 * authoritative on behaviour, the simulation on look, and these captions and
 * scenes are the behaviour half.
 */

/** The interactions a preview can show. One per way of answering. */
export type PreviewScene =
  /** Pick one of a list. */
  | "pick-one"
  /** Pick several of a list. */
  | "pick-many"
  /** Type into a gap inside a sentence. */
  | "fill-gap"
  /** Write prose into a box. */
  | "write"
  /** Drag chips onto fixed targets. */
  | "drag-to-targets"
  /** Put a list into order. */
  | "reorder"
  /** Drop items into buckets. */
  | "bucket"
  /** Select spans inside a passage. */
  | "select-spans"
  /** Draw a curve on axes. */
  | "draw-curve"
  /** Slide markers along a scale. */
  | "place-on-scale"
  /** Type a number and choose its unit. */
  | "number-and-unit"
  /** Type a number into each of several steps. */
  | "number-steps"
  /** Pick a direction for each row. */
  | "pick-direction"
  /** Reply in a conversation. */
  | "converse";

export interface Preview {
  /** The type key this belongs to. */
  type: string;
  /** The scene played. */
  scene: PreviewScene;
  /** One sentence: how this type is answered (§4). */
  caption: string;
  /** What the Check button needs before it lights up (§9.2). */
  answered: string;
  /** Present only where §5 gives part marks — students ask. */
  partial?: string;
}

/**
 * Every type, in catalog order.
 *
 * Captions are written for a student mid-quiz: short, second person, and
 * about the mechanics rather than the subject. None of them says "simply" or
 * "just" — a student who opened this panel already found it not simple.
 */
export const PREVIEWS: Preview[] = [
  // ── Recall ───────────────────────────────────────────────────────────────
  {
    type: "mc",
    scene: "pick-one",
    caption: "Choose the one option that answers the question.",
    answered: "Check lights up once an option is selected.",
  },
  {
    type: "tf",
    scene: "pick-one",
    caption: "Decide whether the statement is true or false.",
    answered: "Check lights up once you pick one.",
  },
  {
    type: "fill",
    scene: "fill-gap",
    caption: "Type the missing word or number into each gap.",
    answered: "Check lights up once every gap has something in it.",
    partial: "Each gap is marked on its own, so three of four gaps earns part marks.",
  },
  {
    type: "short",
    scene: "write",
    caption: "Answer in a sentence or two.",
    answered: "Check lights up once you have written something.",
  },

  // ── Exam-style ───────────────────────────────────────────────────────────
  {
    type: "data",
    scene: "write",
    caption: "Read the chart or table, then answer the question about it.",
    answered: "Check lights up once you have answered.",
  },
  {
    type: "passage",
    scene: "write",
    caption: "Read the source on the left, answer on the right. The passage stays put while you scroll your answer.",
    answered: "Check lights up once you have written something.",
  },
  {
    type: "design",
    scene: "write",
    caption: "Describe how you would test the claim — what you would change, measure and control.",
    answered: "Check lights up once you have written something.",
    partial: "Each part of the design is marked separately.",
  },
  {
    type: "scenario",
    scene: "write",
    caption: "Apply what you know to a situation you have not seen before.",
    answered: "Check lights up once you have written something.",
  },
  {
    type: "why",
    scene: "write",
    caption: "Give your answer, then say why underneath. Both halves are marked.",
    answered: "Check lights up once both the answer and the reason have something in them.",
    partial: "A right answer with a wrong reason earns part marks.",
  },
  {
    type: "case",
    scene: "write",
    caption: "One case, several questions. Each stands on its own — a wrong answer here never blocks the next.",
    answered: "Check lights up once the current part is answered.",
  },

  // ── Concepts ─────────────────────────────────────────────────────────────
  {
    type: "explain",
    scene: "write",
    caption: "Explain it in your own words, as if to someone in your class.",
    answered: "Check lights up once you have written something.",
  },
  {
    type: "connect",
    scene: "drag-to-targets",
    caption: "Drag each item on the left to the one it goes with on the right.",
    answered: "Check lights up once every item is paired.",
    partial: "Each correct pair counts, so most-right earns most of the marks.",
  },
  {
    type: "compare",
    scene: "write",
    caption: "Say how the two differ on each row — not which is better.",
    answered: "Check lights up once every row has an answer.",
    partial: "Rows are marked separately.",
  },
  {
    type: "flaw",
    scene: "write",
    caption: "Find what is wrong with the reasoning, then say how to fix it.",
    answered: "Check lights up once you have named the flaw.",
    partial: "Naming the flaw and fixing it are marked separately.",
  },
  {
    type: "dialogue",
    scene: "converse",
    caption: "A classmate has a misunderstanding. Reply until they see it — up to six turns.",
    answered: "Check lights up after your first reply.",
  },

  // ── Visual ───────────────────────────────────────────────────────────────
  {
    type: "label",
    scene: "drag-to-targets",
    caption: "Drag each label onto the part of the diagram it names.",
    answered: "Check lights up once every slot has a label.",
    partial: "Each slot is marked on its own.",
  },
  {
    type: "sequence",
    scene: "reorder",
    caption: "Put the stages into order. Drag them, or use the arrow keys.",
    answered: "Check lights up straight away — the starting order counts as an answer.",
    partial: "Marked by how many pairs are the right way round, not all-or-nothing.",
  },
  {
    type: "sketch",
    scene: "draw-curve",
    caption: "Draw the shape of the relationship on the axes. The shape matters, not neatness.",
    answered: "Check lights up once you have drawn a line.",
    partial: "Each key point your line passes near earns its mark.",
  },
  {
    type: "sort",
    scene: "bucket",
    caption: "Drag each item into the group it belongs to.",
    answered: "Check lights up once every item is in a group.",
    partial: "Each item is marked on its own.",
  },
  {
    type: "highlight",
    scene: "select-spans",
    caption: "Select the sentences that answer the question. Click again to unselect.",
    answered: "Check lights up once you have selected something.",
    partial: "Marked on how much of the right text you found and how little extra.",
  },
  {
    type: "position",
    scene: "place-on-scale",
    caption: "Slide each marker to where it belongs on the scale.",
    answered: "Check lights up once every marker has been moved.",
    partial: "Getting the order right earns most of the marks even if the exact values are off.",
  },

  // ── Calculate and apply ──────────────────────────────────────────────────
  {
    type: "calc",
    scene: "number-and-unit",
    caption: "Work it out, then enter the number and its unit. You can show your working — it is kept, not marked.",
    answered: "Check lights up once there is a number and a unit.",
    partial: "The right number with the wrong unit earns half.",
  },
  {
    type: "steps",
    scene: "number-steps",
    caption: "Work through it a step at a time. Each step is marked on its own.",
    answered: "Check lights up once every step has a number.",
    partial: "Every correct step counts, even if a later one goes wrong.",
  },
  {
    type: "manip",
    scene: "pick-direction",
    caption: "For each change, say which way the outcome moves.",
    answered: "Check lights up once every row has a direction.",
    partial: "Each row is marked on its own.",
  },
  {
    type: "predict",
    scene: "write",
    caption: "Predict what happens before the result is revealed. Committing first is the point.",
    answered: "Check lights up once you have predicted.",
  },
  {
    type: "build",
    scene: "reorder",
    caption: "Assemble the pieces into something that works. Drag them into place.",
    answered: "Check lights up once every piece is placed.",
    partial: "Each piece in the right place counts.",
  },
];

/** Preview by type key, or undefined for a type with none. */
export const PREVIEW_BY_TYPE: Record<string, Preview> = Object.fromEntries(
  PREVIEWS.map((p) => [p.type, p]),
);

export function previewFor(type: string): Preview | undefined {
  return PREVIEW_BY_TYPE[type];
}
