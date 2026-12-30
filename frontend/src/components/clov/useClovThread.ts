"use client";
/**
 * The conversation with Clov. Each question carries the last few turns, the
 * passage that was selected, and what is open: a note's text as shown, since
 * it may hold edits that are not saved yet, while the server reads originals.
 */
import React from "react";

import { askClov, type ClovSource } from "@/lib/clovApi";
import { crisisSupportIn, crisisSupportInError, type CrisisSupport } from "@/lib/crisisSupport";
import { useLatest } from "@/lib/notes/useLatest";
import type { NotesChatTurn } from "@/lib/types";

/** Something a question was about. */
export interface ClovAbout { name: string; view: "notes" | "original" | "library" }

export interface ClovMessage {
  role: "user" | "ai";
  text: string;
  /** The passage the student had selected when they asked. */
  quote?: string | null;
  /** What was open when they asked. */
  about?: ClovAbout[];
  /** The reply is to go in place of the passage selected on this page. */
  rewriteOn?: string;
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
  /** Clov could not be reached. */
  failed?: boolean;
}

/** Whether a reply can be used: an apology or a notice cannot. */
export const canAct = (m: ClovMessage): boolean => !!m.text && !m.aside && !m.failed;

export interface AskOptions { quote?: string | null; rewriteOn?: string }

export interface ClovThread {
  messages: ClovMessage[];
  busy: boolean;
  ask: (text: string, options?: AskOptions) => boolean;
  clear: () => void;
}

export function useClovThread({ userId, reads, onAnswer }: {
  userId: string;
  /** What is open now. */
  reads: () => { sources: ClovSource[]; about: ClovAbout[] };
  onAnswer: (answer: ClovMessage) => void;
}): ClovThread {
  const [messages, setMessages] = React.useState<ClovMessage[]>([]);
  const [busy, setBusy] = React.useState(false);
  const latest = useLatest({ messages, busy, reads, onAnswer });
  /** A new chat was started: an answer on its way belongs to the old one. */
  const chat = React.useRef(0);

  const ask = React.useCallback((text: string, { quote = null, rewriteOn }: AskOptions = {}) => {
    const message = text.trim();
    if (!message || latest.current.busy) return false;
    const history: NotesChatTurn[] = latest.current.messages
      .filter(m => !m.aside).slice(-5).map(m => ({ role: m.role, text: m.text }));
    const { sources, about } = latest.current.reads();
    const asked: ClovMessage = { role: "user", text: message, quote, about };
    const mine = chat.current;
    setMessages(prev => [...prev, asked]);
    setBusy(true);

    const land = (answer: ClovMessage) => {
      if (mine !== chat.current) return;
      setMessages(prev => [...prev.map(m => (answer.aside && m === asked ? { ...m, aside: true } : m)), answer]);
      setBusy(false);
      latest.current.onAnswer(answer);
    };
    askClov(userId, { message, sources, quote, history }).then(res => {
      const card = crisisSupportIn(res) ?? undefined;
      // The card instead of an answer: `reply` is the same copy as text.
      const cardOnly = !!card && !res.crisis_support_alongside;
      const aside = cardOnly || !!res.integrity;
      land({
        role: "ai", text: cardOnly ? "" : res.reply, crisisSupport: card, aside,
        rewriteOn: quote && !aside ? rewriteOn : undefined,
      });
    }).catch(err => {
      console.error("ask clov failed", err);
      land({
        role: "ai", text: "Clov couldn't answer that just now. Try again in a moment.", failed: true,
        // A refusal (a 429, say) still carries the card its notes matched.
        crisisSupport: crisisSupportInError(err) ?? undefined,
      });
    });
    return true;
  }, [userId, latest]);

  const clear = React.useCallback(() => {
    chat.current += 1;
    setMessages([]);
    setBusy(false);
  }, []);

  return { messages, busy, ask, clear };
}
