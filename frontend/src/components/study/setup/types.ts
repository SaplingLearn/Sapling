/**
 * The contract between the Study hub's "Or study your own way" picker and the
 * four tools it picks between (design board "A · One next step, pick a tool
 * then Start"; the setup modals "ModalQuiz", "ModalCards", "ModalGuide").
 *
 * The hub shows four radio cards. The picked tool's bar is one rectangle of
 * the same height for every tool (design "Tool bar settings v3", owner
 * 2026-12-11): the tool's name over a line saying what Start will run, two
 * rows of choices drawn as tiles (the quiz home's Start card recipe), and one
 * Start whose label follows the pick. What the tool covers is not a choice
 * on the bar: it is the hub's own pick (the exam selected, else the course).
 * "More options" opens the tool's setup dialog for the rest (Clov has none: it
 * opens the Tutor's New plan page, owner 2026-12-11). Start runs the tool with
 * the settings the student last chose for this course, or the tool's defaults.
 *
 * Each tool module (setup/quiz.tsx, setup/cards.tsx, setup/guide.tsx,
 * setup/clov.ts) exports one `StudyToolSetup`. The hub never reaches into a
 * tool: it reads the rows, the summary, the Start label and the start action through this
 * interface only.
 */
import type React from "react";
import type { LucideIcon } from "lucide-react";

export type StudyToolId = "quiz" | "cards" | "guide" | "clov";

/** What every tool is told about where the hub stands. */
export interface ToolContext {
  userId: string;
  courseId: string;
  /** "CS101" */
  courseLabel: string;
  /** The exam the hub has selected; null: the whole course. */
  exam: { id: string; title: string } | null;
  /** Concept ids in the selected exam's scope (every concept when no exam). */
  scopeConceptIds: string[];
  /** Where the tool comes back to (the hub, on this course and exam). */
  returnTo: string;
  /** The hub's fade-out navigation; every leave goes through it. */
  onNavigate: (href: string) => void;
}

/** One tile in a row of the bar: "Shuffled" over "Mixed across concepts". */
export interface ToolChoice {
  key: string;
  label: string;
  /** The muted line under the label. */
  sub?: string;
  /** The tile's picture (first row only). */
  icon?: LucideIcon;
}

/** A labelled row of tiles; one tile is the setting. */
export interface ToolField<S> {
  kind: "choice";
  key: string;
  /** "Style", "Length". */
  label: string;
  /** null while what they are is still being read: the row keeps its height. */
  choices: ToolChoice[] | null;
  /** The picked choice; null: none of these (a mix set under More options). */
  value: string | null;
  /** The settings with `choice` picked. */
  pick: (settings: S, choice: string) => S;
}

/** A labelled row that says something instead of offering a choice. */
export interface ToolNote {
  kind: "note";
  key: string;
  label: string;
  note: string;
}

/** The bar's two rows: tiles with pictures, then small tiles (side by side
 *  when there are two). Every tool has both, so the bar never changes height
 *  when the pick moves. */
export interface ToolRows<S> {
  first: ToolField<S> | ToolNote;
  second: (ToolField<S> | ToolNote)[];
}

/** The setup dialog each tool owns (opened by More options). */
export interface ToolSetupDialogProps<S> {
  open: boolean;
  onClose: () => void;
  ctx: ToolContext;
  /** The settings the dialog opens on. */
  settings: S;
  /** Save without starting (the dialog's secondary "Save for next time"). */
  onSave: (settings: S) => void;
}

export interface ToolStart {
  /** Run the tool with these settings (may POST, then navigate). */
  start: () => void;
  busy: boolean;
  /** A plain-words failure to show under the bar, or null. */
  error: string | null;
}

export interface StudyToolSetup<S> {
  id: StudyToolId;
  /** "Quiz", "Flashcards", "Study guide", "Ask Clov". */
  title: string;
  /** One line under the title: "Test yourself on the exam". */
  purpose: string;
  /** Settings when the student has chosen none for this course. */
  defaults: (ctx: ToolContext) => S;
  /** Drops anything no longer valid (a concept gone, an exam renamed). */
  normalize: (saved: unknown, ctx: ToolContext) => S | null;
  /** The bar's two rows of settings. */
  rows: (settings: S, ctx: ToolContext) => ToolRows<S>;
  /** The line under the bar's title: what Start runs ("Midterm 1 · 9
   *  concepts · about 16 min"). */
  summary: (settings: S, ctx: ToolContext) => string;
  /** "Start quiz", "Start flashcards", "Continue reading", "Start chat". */
  startLabel: (settings: S, ctx: ToolContext) => string;
  /** React hook: how Start runs. */
  useStart: (settings: S, ctx: ToolContext) => ToolStart;
  /** The More options dialog; null: More options is a link instead (`changeHref`). */
  Dialog: React.ComponentType<ToolSetupDialogProps<S>> | null;
  /** More options as a link; null: none for these settings (Ask Clov's chat,
   *  which has nothing to set). */
  changeHref?: (ctx: ToolContext, settings: S) => string | null;
  /** The link's words when they are not "More options" ("New guide").
   *  Optional: the hub says "More options" without it. */
  changeLabel?: (settings: S, ctx: ToolContext) => string;
  /** testid stem: `study-tool-${id}` is the card, `study-setup-${id}` the dialog. */
}
