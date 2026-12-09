/**
 * "How to answer" — one preview per question type (Phase 3 step 4; spec §9.2).
 *
 * The `?` button on a question opens a small animation showing how this type
 * is answered. Twenty-six types is a lot of ways to answer a question, and a
 * student meeting `position` or `manip` for the first time should not have to
 * work out the interaction while also doing the thinking.
 *
 * **One per type, plus one per variant that is answered differently.** There
 * are 27 previews for 26 types: `sequence` has a second one, `rank`, because
 * a student ranking things ("most first") reads the numbered places 1, 2, 3
 * differently from one putting steps in the order they happen. That is the
 * catalog's `sequence.rank` variant, so a preview may name a `variant`, and
 * `previewFor` prefers it over the type's own.
 *
 * **Shape, not pixels.** Each type declares a SCENE — a handful of generic
 * interactions (pick one, drag these, type a number) — plus a caption. The
 * scene vocabulary is deliberately small and shared: a `label` and a `sort`
 * are both "move these onto those", and building twenty-six bespoke
 * animations would be twenty-six things to keep in step with twenty-six
 * renderers.
 *
 * **Every line here is true of the renderer.** The captions began as the
 * design handoff's (`qtype-previews.js`), and where the handoff promised
 * something the type does not do (a reason after a ranking, a microphone, a
 * direction per row) the caption now says what the student will find. The
 * scene is chosen the same way: a type answered by choosing shows a choice,
 * not a text box.
 *
 * `answered` is what each type's `...Answered` function in `types/` asks for
 * before Check lights, and `partial` is where the grader gives part marks
 * (`backend/services/quiz_v2/grading`). A type marked all-or-nothing has no
 * `partial`.
 */

/** The interactions a preview can show. One per way of answering. */
export type PreviewScene =
  /** Pick one of a list. */
  | "pick-one"
  /** Type into a gap inside a sentence. */
  | "fill-gap"
  /** Write prose into a box. */
  | "write"
  /** Move chips onto fixed targets. */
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
  /** Reply in a conversation. */
  | "converse"
  /** Carry one item to first place in a numbered list. */
  | "rank";

export interface Preview {
  /** The type key this belongs to. */
  type: string;
  /** The catalog variant this is for (`sequence.rank`), as an item's
   *  `variant` carries it. Absent on the preview a type shows by default. */
  variant?: string;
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
 * Every type, in catalog order, each variant's preview after its type's.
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
    caption: "Pick one answer, or every answer that fits when the question says “Select all that apply”.",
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
    scene: "pick-one",
    caption: "Read the chart, then pick the answer the evidence supports.",
    answered: "Check lights up once every part has an answer.",
    partial: "Where there are several parts, each is marked on its own.",
  },
  {
    type: "passage",
    scene: "select-spans",
    caption: "Read the passage and answer each part. Where a part asks for evidence, select the sentence that shows it.",
    answered: "Check lights up once every part has an answer.",
    partial: "Each part is marked on its own.",
  },
  {
    type: "design",
    scene: "pick-one",
    caption: "Choose what to change, what to measure and what to compare against.",
    answered: "Check lights up once every part has a choice.",
    partial: "Each part of the design is marked separately.",
  },
  {
    type: "scenario",
    scene: "write",
    caption: "Apply what you know to a situation you haven't seen.",
    answered: "Check lights up once you have written a few words.",
  },
  {
    type: "why",
    scene: "pick-one",
    caption: "Pick an answer, then the reason behind it.",
    answered: "Check lights up once you have picked both an answer and a reason.",
    partial: "A right answer with a wrong reason earns part marks.",
  },
  {
    type: "case",
    scene: "write",
    caption: "Answer linked questions about one case. Some parts are a choice and some are written.",
    answered: "Check lights up once every part is answered.",
    partial: "Each part is marked on its own.",
  },

  // ── Concepts ─────────────────────────────────────────────────────────────
  {
    type: "explain",
    scene: "write",
    caption: "Explain it in your own words.",
    answered: "Check lights up once you have written a few words.",
  },
  {
    type: "connect",
    scene: "drag-to-targets",
    caption: "Select an item, then its match. You can also drag one onto the other.",
    answered: "Check lights up once every item is paired.",
    partial: "Each correct pair counts, so most-right earns most of the marks.",
  },
  {
    type: "compare",
    scene: "fill-gap",
    caption: "Fill each cell of the table.",
    answered: "Check lights up once every cell has an answer.",
    partial: "Each cell is marked on its own.",
  },
  {
    type: "flaw",
    scene: "pick-one",
    caption: "Select the wrong line, then type a fix.",
    answered: "Check lights up once you have chosen a line and written a fix.",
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
    caption: "Move each label to its numbered place on the diagram.",
    answered: "Check lights up once every place has a label.",
    partial: "Each place is marked on its own.",
  },
  {
    type: "sequence",
    scene: "reorder",
    caption: "Drag the rows into the order they happen, or use the arrows.",
    answered: "Check lights up straight away — the starting order counts as an answer.",
    partial: "Marked by how many pairs are the right way round, not all-or-nothing.",
  },
  {
    // The catalog's `sequence.rank`. `answered` and `partial` are
    // `sequence`'s word for word, because the two variants are answered and
    // graded identically and only what the order means differs
    // (`services/quiz_v2/types/sequence.py`: there is no reason to write).
    type: "sequence",
    variant: "sequence.rank",
    scene: "rank",
    caption: "Drag the rows to rank them as the question asks, number 1 at the top, or use the arrows.",
    answered: "Check lights up straight away — the starting order counts as an answer.",
    partial: "Marked by how many pairs are the right way round, not all-or-nothing.",
  },
  {
    type: "sketch",
    scene: "draw-curve",
    caption: "Draw on the graph, or say what shape the line has. Sapling marks key points after.",
    answered: "Check lights up once you have drawn a line or chosen a shape.",
    partial: "Each key point your line passes near earns its mark.",
  },
  {
    type: "sort",
    scene: "bucket",
    caption: "Put each item into the right group.",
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
    caption: "Drag each marker along its line of the scale.",
    answered: "Check lights up once every marker has been moved.",
    partial: "Getting the order right earns most of the marks even if the exact values are off.",
  },

  // ── Calculate and apply ──────────────────────────────────────────────────
  {
    type: "calc",
    scene: "number-and-unit",
    caption: "Enter a number and choose its unit. Any working you add is kept but not marked.",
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
    scene: "place-on-scale",
    caption: "Move the slider to the setting you think is right, then check it.",
    answered: "Check lights up once you have moved the slider.",
  },
  {
    type: "predict",
    scene: "pick-one",
    caption: "Commit to a prediction, then see what happens.",
    answered: "Check lights up once you have predicted.",
  },
  {
    type: "build",
    scene: "drag-to-targets",
    caption: "Assemble the answer by choosing pieces in order. Some are decoys.",
    answered: "Check lights up once you have chosen a piece.",
  },
];

/** A type's default preview by type key, or undefined for a type with none.
 *  Variant previews are left out: keyed by type, `rank` would replace
 *  `sequence` for every sequence question. */
export const PREVIEW_BY_TYPE: Record<string, Preview> = Object.fromEntries(
  PREVIEWS.filter((p) => !p.variant).map((p) => [p.type, p]),
);

/** The previews that belong to one variant, by variant key. */
export const PREVIEW_BY_VARIANT: Record<string, Preview> = Object.fromEntries(
  PREVIEWS.flatMap((p) => (p.variant ? [[p.variant, p]] : [])),
);

/**
 * The preview for an item: its variant's if that variant has one of its own,
 * otherwise its type's.
 *
 * Most variants (`mc.multi`, `sequence.time`) are answered the way their type
 * is and have no entry, so an unknown or missing variant is the ordinary case
 * and not an error. A variant only counts for the type it is listed under.
 */
export function previewFor(type: string, variant?: string | null): Preview | undefined {
  const forVariant = variant ? PREVIEW_BY_VARIANT[variant] : undefined;
  return forVariant?.type === type ? forVariant : PREVIEW_BY_TYPE[type];
}
