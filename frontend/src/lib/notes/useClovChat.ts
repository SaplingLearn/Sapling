"use client";
/**
 * Ask Clov: the chat beside the notes, or beside an original.
 *
 * Each question carries the notes text AS SHOWN (the student may have unsaved
 * edits), the last few turns, and the passage they selected. About an original
 * it carries no text: the server reads the document. A reply is plain text; the
 * panel offers to drop it into the notes or copy it.
 */
import React from "react";

import { crisisSupportIn, crisisSupportInError, type CrisisSupport } from "@/lib/crisisSupport";
import { askDocumentNotes } from "@/lib/notesApi";
import type { NotesChatTurn } from "@/lib/types";

export interface ClovMessage {
  role: "user" | "ai";
  text: string;
  /** The passage the student had selected when they asked. */
  quote?: string | null;
  /**
   * The reply is a rewrite of that passage, so "Insert" should REPLACE the
   * selection rather than add a quote below it.
   */
  forRewrite?: boolean;
  /**
   * The crisis-support card this answer carries (docs/safety/crisis-support.md).
   * With no `text` it is the whole answer; with some it sits above the reply.
   */
  crisisSupport?: CrisisSupport;
  /**
   * Sapling's own words rather than Clov's (a card, or a notice about an open
   * learning check), or the question that drew them. Shown, but not sent as
   * history: the server would answer the next question the same way.
   */
  aside?: boolean;
}

/** What a chat is about: the student's notes, or the file they uploaded. */
export type ClovAbout = "notes" | "original";

/** The empty state's four openers, from the design. */
export const SUGGESTIONS: Record<ClovAbout, string[]> = {
  notes: [
    "Explain the difficult parts",
    "How can I improve these notes?",
    "What's missing from my notes?",
    "Quiz me on this",
  ],
  original: [
    "Summarize the main points",
    "Explain the difficult parts",
    "What should I remember from this?",
    "Quiz me on this",
  ],
};

export interface ClovChat {
  messages: ClovMessage[];
  busy: boolean;
  input: string;
  setInput: (v: string) => void;
  quote: string | null;
  setQuote: (q: string | null) => void;
  ask: (text: string, quote?: string | null, forRewrite?: boolean) => void;
  send: () => void;
  clear: () => void;
}

export interface ClovChatInput {
  documentId: string;
  userId: string;
  about?: ClovAbout;
  /** The notes text as currently shown; none for an original. */
  readNotes?: () => string;
  /** Opens the panel when a selection action asks a question. */
  openPanel: () => void;
}

/** Whether a reply can go into the notes: an apology or a notice cannot. */
export function canAct(m: ClovMessage): boolean {
  return !!m.text && !m.aside && !/^Clov couldn't answer/.test(m.text);
}

export function useClovChat(input: ClovChatInput): ClovChat {
  const { documentId, userId, about = "notes", readNotes, openPanel } = input;
  const [messages, setMessages] = React.useState<ClovMessage[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [text, setText] = React.useState("");
  const [quote, setQuote] = React.useState<string | null>(null);

  const readRef = React.useRef(readNotes);
  readRef.current = readNotes;
  const openRef = React.useRef(openPanel);
  openRef.current = openPanel;

  const ask = React.useCallback((
    message: string, withQuote?: string | null, forRewrite = false,
  ) => {
    const body = message.trim();
    if (!body || busy) return;

    const history: NotesChatTurn[] = messages.filter(m => !m.aside).slice(-5).map(m => ({
      role: m.role, text: m.text,
    }));
    const asked: ClovMessage = { role: "user", text: body, quote: withQuote ?? null };
    setMessages(prev => [...prev, asked]);
    setText("");
    setQuote(null);
    setBusy(true);
    openRef.current();

    void (async () => {
      try {
        const res = await askDocumentNotes(documentId, userId, {
          message: body,
          about,
          notes: readRef.current?.() ?? "",
          quote: withQuote ?? null,
          history,
        });
        const card = crisisSupportIn(res) ?? undefined;
        // The card instead of an answer: `reply` is the same copy as text.
        const cardOnly = !!card && !res.crisis_support_alongside;
        const aside = cardOnly || !!res.integrity;
        setMessages(prev => [
          ...prev.map(m => (aside && m === asked ? { ...m, aside } : m)),
          {
            role: "ai",
            text: cardOnly ? "" : res.reply,
            forRewrite: forRewrite && !!withQuote && !aside,
            crisisSupport: card,
            aside,
          },
        ]);
      } catch (err) {
        console.error("ask clov failed", err);
        setMessages(prev => [...prev, {
          role: "ai",
          text: "Clov couldn't answer that just now. Try again in a moment.",
          // A refusal (a 429, say) still carries the card its notes matched.
          crisisSupport: crisisSupportInError(err) ?? undefined,
        }]);
      } finally {
        setBusy(false);
      }
    })();
  }, [busy, messages, documentId, userId, about]);

  return {
    messages,
    busy,
    input: text,
    setInput: setText,
    quote,
    setQuote,
    ask,
    send: () => ask(text, quote),
    clear: () => { setMessages([]); setQuote(null); },
  };
}
