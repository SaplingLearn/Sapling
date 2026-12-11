/**
 * The contract between the Study hub's "Or study your own way" picker and the
 * four tools it picks between (design board "A · One next step, pick a tool
 * then Start"; the setup modals "ModalQuiz", "ModalCards", "ModalGuide").
 *
 * The hub shows four radio cards. The picked tool's bar shows its settings as
 * chips, a Change link and one Start button whose label follows the pick.
 * Change opens the tool's setup dialog (Clov has none: it opens the Tutor's
 * New plan page, owner 2026-12-11). Start runs the tool with the settings the
 * student last chose for this course, or the tool's defaults.
 *
 * Each tool module (setup/quiz.tsx, setup/cards.tsx, setup/guide.tsx,
 * setup/clov.ts) exports one `StudyToolSetup`. The hub never reaches into a
 * tool: it reads chips, the Start label and the start action through this
 * interface only.
 */
import type React from "react";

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

/** One chip in the picked tool's bar: "Midterm Exam 1", "12 questions". */
export interface SetupChip {
  key: string;
  label: string;
}

/** The setup dialog each tool owns (opened by Change). */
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
  chips: (settings: S, ctx: ToolContext) => SetupChip[];
  /** "Start quiz", "Start flashcards", "Continue reading", "Start chat". */
  startLabel: (settings: S, ctx: ToolContext) => string;
  /** React hook: how Start runs. */
  useStart: (settings: S, ctx: ToolContext) => ToolStart;
  /** The Change dialog; null: Change is a link instead (`changeHref`). */
  Dialog: React.ComponentType<ToolSetupDialogProps<S>> | null;
  changeHref?: (ctx: ToolContext) => string;
  /** The Change link's words when they are not "Change" ("New guide",
   *  "Past chats"). Optional: the hub says "Change" without it. */
  changeLabel?: (settings: S, ctx: ToolContext) => string;
  /** testid stem: `study-tool-${id}` is the card, `study-setup-${id}` the dialog. */
}
