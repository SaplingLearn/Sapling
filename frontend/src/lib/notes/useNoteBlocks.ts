"use client";
/**
 * What a click inside the editor does to a block: tick a checklist item, show
 * an answer, switch a matrix between 2×2 and 3×3, and remove a
 * block. (Tables have their own: `components/notes/useTableTools.ts`.)
 *
 * The editor is a `contentEditable`, so every block is markup carrying
 * `data-act` attributes, and this is the one delegated handler that reads
 * them — which is why a block that comes back from a save behaves without
 * being re-wired.
 *
 * Ported from `onEdClick` / `onEdInput` in `designs/Sapling Notes.dc.html`.
 */
import React from "react";

import { BLOCKS, handleCodeShortcutInput, matrixOutput } from "./blocks";
import { handleChecklistInput, handleChecklistKeyDown } from "./checklistKeys";
import { focusCode, handleCodeKeyDown } from "./codeEditors";
import {
  DECK, addCard, editDeck, finishDeck, flipCard, handleDeckInput, handleDeckKeyDown, isEditingDeck, removeCard,
  stepCard,
} from "./decks";
import { TOGGLE, handleToggleInput, handleToggleKeyDown, setToggleOpen } from "./toggles";
import { useLatest } from "./useLatest";

export interface NoteBlocks {
  /** Delegated click handler for the editor. */
  onClick: (e: React.MouseEvent) => void;
  /** Delegated input handler, for the inputs blocks contain. */
  onInput: (e: React.FormEvent) => void;
  /** Delegated keydown handler: the keys a checklist and a toggle take. */
  onKeyDown: (e: React.KeyboardEvent) => void;
}

export interface NoteBlocksInput {
  onChange: () => void;
  /** Re-renders graphs and equations after a block is replaced. */
  refresh: () => void;
  /** A code block's language button was pressed. */
  onCodeLang: (btn: HTMLElement) => void;
  /** Cards are wanted for this deck, made from the note. */
  onMakeCards: (deck: HTMLElement) => void;
  /** The note as it is stored, and a step for Undo from one of those to the next. */
  page: () => string;
  record: (before: string, undo: () => void, redo: () => void) => void;
}

/** One block action. False when it changed nothing worth saving. */
type Action = (btn: HTMLElement, blk: HTMLElement | null) => boolean | void;

const remove: Action = (_btn, blk) => {
  if (!blk) return false;
  // The empty paragraph the block was inserted with goes too, so removing a
  // block does not leave a gap behind.
  const next = blk.nextSibling as HTMLElement | null;
  if (next && next.tagName === "P" && !next.textContent?.trim()) next.remove();
  blk.remove();
  return true;
};

const toggleCheck: Action = btn => {
  const li = btn.closest("li");
  if (!li) return false;
  li.setAttribute("data-done", li.getAttribute("data-done") === "1" ? "0" : "1");
};

/** A toggle's arrow, or a flashcard's flip. Which side is up is not saved. */
const toggleOpen: Action = (_btn, blk) => {
  if (blk?.matches(TOGGLE)) { setToggleOpen(blk, blk.dataset.open !== "1"); return true; }
  if (blk?.matches(DECK)) flipCard(blk);
  return false;
};

/** What a deck does that leaves the note as it was: a new card is blank, and not saved until it is not. */
const onDeck = (run: (blk: HTMLElement) => void): Action => (_btn, blk) => {
  if (blk) run(blk);
  return false;
};

const resizeMatrix = (n: 2 | 3): Action => (_btn, blk) => {
  if (!blk) return false;
  const tmp = document.createElement("div");
  tmp.innerHTML = BLOCKS.matrix(n);
  const replacement = tmp.firstChild;
  if (!replacement) return false;
  blk.replaceWith(replacement);
};

/**
 * Copy a code block's source to the clipboard, and say so on the button for
 * a beat. The label is restored from `textContent` rather than a stored flag
 * so a block saved mid-copy still reads "Copy" when it comes back.
 */
function copyCode(btn: HTMLElement, blk: HTMLElement | null): boolean {
  const code = blk?.querySelector(".code-ed code")?.textContent ?? "";
  void navigator.clipboard?.writeText(code).then(() => {
    btn.textContent = "Copied";
    setTimeout(() => { btn.textContent = "Copy"; }, 1200);
  }).catch(() => { btn.textContent = "Copy failed"; });
  // Nothing in the document changed, so no save and no re-render.
  return false;
}

const ACTIONS: Record<string, Action> = {
  del: remove,
  "code-copy": copyCode,
  check: toggleCheck,
  open: toggleOpen,
  "fc-prev": onDeck(blk => stepCard(blk, -1)),
  "fc-next": onDeck(blk => stepCard(blk, 1)),
  "fc-edit": onDeck(editDeck),
  "fc-add": onDeck(addCard),
  "fc-done": onDeck(finishDeck),
  mx2: resizeMatrix(2),
  mx3: resizeMatrix(3),
};

export function useNoteBlocks({ onChange, refresh, onCodeLang, onMakeCards, page, record }: NoteBlocksInput): NoteBlocks {
  const changeRef = useLatest(onChange);
  const refreshRef = useLatest(refresh);
  const langRef = useLatest(onCodeLang);
  const historyRef = useLatest({ page, record });
  const makeRef = useLatest(onMakeCards);

  const onClick = React.useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const btn = target.closest?.("[data-act]") as HTMLElement | null;
    if (!btn) {
      // A click turns a card over, unless it ends a drag across its words.
      const deck = target.closest?.(".fc-card")?.closest<HTMLElement>(DECK);
      if (deck && !isEditingDeck(deck) && window.getSelection()?.isCollapsed !== false) flipCard(deck);
      return;
    }
    const act = btn.getAttribute("data-act") || "";
    // The graph block has its own handler; its actions all start `g-`.
    if (act.startsWith("g-")) return;
    if (act === "code-lang") { langRef.current(btn); return; }
    if (act === "fc-make") { makeRef.current(btn.closest<HTMLElement>(DECK)!); return; }
    if (act === "fc-del") {
      const before = historyRef.current.page();
      const step = removeCard(btn.closest<HTMLElement>(".fc-card")!);
      if (step) historyRef.current.record(before, step.undo, step.redo);
      return;
    }
    const run = ACTIONS[act];
    if (!run) return;

    e.preventDefault();
    const blk = btn.closest(".blk") as HTMLElement | null;
    if (run(btn, blk) === false) return;
    refreshRef.current();
    changeRef.current();
  }, [changeRef, refreshRef, langRef, historyRef, makeRef]);

  /**
   * The keys a checklist and a toggle take: `checklistKeys.ts` and
   * `toggles.ts` decide what changed, this only applies the usual
   * preventDefault-then-react-to-it shape every other delegated handler
   * here uses. An Enter that ends an input method's composition is not one.
   */
  const onKeyDown = React.useCallback((e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    // The language button's own keys: Enter and Space press it, Down opens it.
    const lang = (e.target as HTMLElement).closest?.<HTMLElement>(".code-lang");
    if (lang) {
      if (e.key !== "ArrowDown") return;
      e.preventDefault();
      langRef.current(lang);
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (handleDeckKeyDown(e.target as HTMLElement, { key: e.key, shiftKey: e.shiftKey, mod })) {
      e.preventDefault();
      changeRef.current();
      return;
    }
    if (!mod && !e.shiftKey && !e.altKey && handleCodeKeyDown(e.key)) {
      e.preventDefault();
      // An arrow only moves the caret; the others may have taken an empty line.
      if (!e.key.startsWith("Arrow")) changeRef.current();
      return;
    }
    if (!(!mod && handleChecklistKeyDown(e.key, e.shiftKey))
      && !handleToggleKeyDown({ key: e.key, shiftKey: e.shiftKey, mod })) return;
    e.preventDefault();
    refreshRef.current();
    changeRef.current();
  }, [changeRef, refreshRef, langRef]);

  const onInput = React.useCallback((e: React.FormEvent) => {
    const el = e.target as HTMLElement;

    // A native Enter inside `ul.check` already split the `<li>`; a `[]`/
    // `[ ]`+space just typed may have started a new one. Neither needs
    // `preventDefault` (nothing here fights the browser), so it runs
    // before the rest of this handler rather than instead of it.
    handleChecklistInput();

    // Same story for ```` ``` ````+space: turn it into a code block the way
    // `handleChecklistInput` turns `[]`+space into a checklist. Runs after,
    // not instead, for the same reason (nothing here fights the browser).
    const code = handleCodeShortcutInput();
    if (code) {
      focusCode(code);
      refreshRef.current();
    }
    handleToggleInput();
    handleDeckInput(el);

    if (el?.tagName === "INPUT") {
      const field = el as HTMLInputElement;
      // The VALUE ATTRIBUTE, not the property: only the attribute survives
      // `innerHTML` being saved and read back.
      field.setAttribute("value", field.value);

      const blk = field.closest(".blk") as HTMLElement | null;
      if (blk?.dataset.blk === "matrix") {
        const o = matrixOutput(
          [...blk.querySelectorAll<HTMLInputElement>(".mx-grid input")].map(i => i.value),
        );
        const out = blk.querySelector(".mx-out");
        const note = blk.querySelector(".mx-note");
        if (out) out.innerHTML = o.out;
        if (note) note.textContent = o.note;
      }
    }
    changeRef.current();
  }, [changeRef, refreshRef]);

  return { onClick, onInput, onKeyDown };
}
