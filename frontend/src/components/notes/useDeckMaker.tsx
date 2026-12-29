"use client";
/**
 * "Generate from notes" on a flashcard block: cards made from the note they
 * are in.
 *
 * They come from the Study flashcards' own generator (`importGenerate`, the
 * "Paste notes" of its AI tab), so the prompt, the limits, the crisis screen
 * and the answers it holds back are the same in both places. Nothing is stored
 * by it: the cards are the note's, and one Undo takes them out.
 */
import React from "react";

import { useCrisisSupport } from "@/components/safety/CrisisSupportCard";
import { importGenerate } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { withheldNotice } from "@/lib/integrityNotice";
import { notesText } from "@/lib/notes/codeEditors";
import { addMadeCards, setDeckBusy } from "@/lib/notes/decks";
import { useLatest } from "@/lib/notes/useLatest";

/** The fewest the Study tab offers: a deck in a note is read among the notes. */
const COUNT = 10;
/** The most text the generator takes (`ImportGenerateBody`). */
const MOST = 200_000;

export interface DeckMakerInput {
  editorRef: React.RefObject<HTMLElement | null>;
  userId: string;
  readOnly: boolean;
  flash: (message: string) => void;
  page: () => string;
  record: (before: string, undo: () => void, redo: () => void) => void;
  /** Draws the equations in what was added. */
  refresh: () => void;
}

export function useDeckMaker(input: DeckMakerInput) {
  const latest = useLatest(input);
  const { intercept, dialog } = useCrisisSupport();

  const make = React.useCallback(async (deck: HTMLElement) => {
    const { editorRef, userId, flash } = latest.current;
    const text = editorRef.current ? notesText(editorRef.current).trim().slice(0, MOST) : "";
    if (deck.dataset.busy || !userId) return;
    if (!text) { flash("Write some notes first, then make cards from them"); return; }
    setDeckBusy(deck, true);
    try {
      const res = await importGenerate(userId, { source: "paste", text, count: COUNT, difficulty: "recall" });
      // The note may have been replaced, finished or left in the meantime.
      if (intercept(res) || !deck.isConnected || latest.current.readOnly) return;
      const before = latest.current.page();
      const made = addMadeCards(deck, res.cards);
      if (made.count) {
        latest.current.refresh();
        latest.current.record(before, made.undo, made.redo);
      }
      flash(res.withheld
        ? withheldNotice(res.withheld, "card")
        : made.count ? `Added ${made.count} ${made.count === 1 ? "card" : "cards"}` : "No new cards came back. Try again.");
    } catch (err) {
      flash(humanizeError(err, "Couldn't generate cards. Try again."));
    } finally {
      setDeckBusy(deck, false);
    }
  }, [latest, intercept]);

  return { make, dialog };
}
