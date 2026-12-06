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
 * **The captions are the design handoff's, verbatim** (`qtype-previews.js`
 * in the Sapling Quiz Design Handoff export). The handoff's own rule is to
 * keep its given text word for word, and §0 gives the simulation the last
 * word on what a student reads.
 *
 * `answered` and `partial` below are the other half and come from §4 — what
 * counts as answered, and where part marks come from — because those are
 * behaviour, where the spec wins.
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
    caption: "Pick one answer. Works for concepts or calculations.",
    answered: "Check lights up once an option is selected.",
  },
  {
    type: "tf",
    scene: "pick-one",
    caption: "Decide if the statement is true. Works for concepts or calculations.",
    answered: "Check lights up once you pick one.",
  },
  {
    type: "fill",
    scene: "fill-gap",
    caption: "Type the missing words in the sentence.",
    answered: "Check lights up once every gap has something in it.",
    partial: "Each gap is marked on its own, so three of four gaps earns part marks.",
  },
  {
    type: "short",
    scene: "write",
    caption: "Answer in a sentence.",
    answered: "Check lights up once you have written something.",
  },

  // ── Exam-style ───────────────────────────────────────────────────────────
  {
    type: "data",
    scene: "write",
    caption: "Read the chart, then answer from the evidence.",
    answered: "Check lights up once you have answered.",
  },
  {
    type: "passage",
    scene: "write",
    caption: "Read the passage, mark the evidence, then answer.",
    answered: "Check lights up once you have written something.",
  },
  {
    type: "design",
    scene: "write",
    caption: "Choose what to change, what to measure and what to compare against.",
    answered: "Check lights up once you have written something.",
    partial: "Each part of the design is marked separately.",
  },
  {
    type: "scenario",
    scene: "write",
    caption: "Apply what you know to a situation you haven't seen.",
    answered: "Check lights up once you have written something.",
  },
  {
    type: "why",
    scene: "write",
    caption: "Pick an answer, then the reason behind it.",
    answered: "Check lights up once both the answer and the reason have something in them.",
    partial: "A right answer with a wrong reason earns part marks.",
  },
  {
    type: "case",
    scene: "write",
    caption: "Answer linked questions about one case.",
    answered: "Check lights up once the current part is answered.",
  },

  // ── Concepts ─────────────────────────────────────────────────────────────
  {
    type: "explain",
    scene: "write",
    caption: "Type it, or tap the mic and say it out loud.",
    answered: "Check lights up once you have written something.",
  },
  {
    type: "connect",
    scene: "drag-to-targets",
    caption: "Click an item, then its match.",
    answered: "Check lights up once every item is paired.",
    partial: "Each correct pair counts, so most-right earns most of the marks.",
  },
  {
    type: "compare",
    scene: "write",
    caption: "Fill each cell of the table.",
    answered: "Check lights up once every row has an answer.",
    partial: "Rows are marked separately.",
  },
  {
    type: "flaw",
    scene: "write",
    caption: "Click the wrong line, then type a fix.",
    answered: "Check lights up once you have named the flaw.",
    partial: "Naming the flaw and fixing it are marked separately.",
  },
  {
    type: "dialogue",
    scene: "converse",
    caption: "Chat with a classmate who's confused.",
    answered: "Check lights up after your first reply.",
  },

  // ── Visual ───────────────────────────────────────────────────────────────
  {
    type: "label",
    scene: "drag-to-targets",
    caption: "Drag labels onto the diagram.",
    answered: "Check lights up once every slot has a label.",
    partial: "Each slot is marked on its own.",
  },
  {
    type: "sequence",
    scene: "reorder",
    caption: "Drag the cards into the right order.",
    answered: "Check lights up straight away — the starting order counts as an answer.",
    partial: "Marked by how many pairs are the right way round, not all-or-nothing.",
  },
  {
    type: "sketch",
    scene: "draw-curve",
    caption: "Draw on the graph. Sapling marks key points after.",
    answered: "Check lights up once you have drawn a line.",
    partial: "Each key point your line passes near earns its mark.",
  },
  {
    type: "sort",
    scene: "bucket",
    caption: "Drop each item into the right group.",
    answered: "Check lights up once every item is in a group.",
    partial: "Each item is marked on its own.",
  },
  {
    type: "highlight",
    scene: "select-spans",
    caption: "Select the parts that answer the question.",
    answered: "Check lights up once you have selected something.",
    partial: "Marked on how much of the right text you found and how little extra.",
  },
  {
    type: "position",
    scene: "place-on-scale",
    caption: "Drag markers along the scale.",
    answered: "Check lights up once every marker has been moved.",
    partial: "Getting the order right earns most of the marks even if the exact values are off.",
  },

  // ── Calculate and apply ──────────────────────────────────────────────────
  {
    type: "calc",
    scene: "number-and-unit",
    caption: "Enter a number and unit. Show your working.",
    answered: "Check lights up once there is a number and a unit.",
    partial: "The right number with the wrong unit earns half.",
  },
  {
    type: "steps",
    scene: "number-steps",
    caption: "Work it out one step at a time. Each step is checked.",
    answered: "Check lights up once every step has a number.",
    partial: "Every correct step counts, even if a later one goes wrong.",
  },
  {
    type: "manip",
    scene: "pick-direction",
    caption: "Move the slider to your answer, then check it.",
    answered: "Check lights up once every row has a direction.",
    partial: "Each row is marked on its own.",
  },
  {
    type: "predict",
    scene: "write",
    caption: "Commit to a prediction, then watch what happens.",
    answered: "Check lights up once you have predicted.",
  },
  {
    type: "build",
    scene: "reorder",
    caption: "Assemble the answer from blocks. Some are decoys.",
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
