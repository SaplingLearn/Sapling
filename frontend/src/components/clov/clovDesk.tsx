"use client";
/**
 * How the Library's pages and Clov meet. Clov is one for the whole screen and
 * belongs to no page: a page says here what it is, how its text is read and
 * how something is put into it, and can hand Clov a passage.
 */
import React from "react";

import { useLatest } from "@/lib/notes/useLatest";
import type { ClovBlock } from "@/lib/notes/clovBlocks";
import type { NoteEdit } from "@/lib/notes/suggestions";
import type { ClovMessage } from "./useClovThread";

/** Where the pointer is, on the screen. */
export interface Point { x: number; y: number }

export interface ClovPage {
  /** Its tab's id. */
  id: string;
  docId: string;
  view: "notes" | "original";
  name: string;
  /** Its text as shown. */
  text?: () => string;
  /** Put a reply into it; absent where nothing can be. */
  insert?: (m: ClovMessage, at?: Point) => void;
  insertBlock?: (block: ClovBlock, at?: Point) => void;
  /** Show where something carried over it would land (null: put that away).
   *  False when the point is not over it. */
  aim?: (at: Point | null) => boolean;
  /** Show changes for the student to decide on, and decide on all of them. */
  suggest?: (edits: NoteEdit[]) => void;
  settle?: (accept: boolean) => void;
  /** How many changes wait for the student. */
  waiting?: number;
  /** Go to these words of it and mark them for a moment. */
  show?: (quote: string) => void;
}

/** What a page asks Clov about a passage. */
export interface ClovAsk {
  quote: string;
  /** Asked at once. Without it the passage waits for the student's question. */
  message?: string;
  /** The answer is to go in place of the passage. */
  rewrite?: boolean;
}

type Pages = ReadonlyMap<string, ClovPage>;
/** How long a page has to come to the front before it is asked to show words. */
const IN_FRONT_MS = 80;

type OnAsk = (ask: ClovAsk, page: string) => void;

function createDesk() {
  let pages: Pages = new Map();
  let onAsk: OnAsk | null = null;
  /** Words of an original that has still to open. */
  let wanted: { docId: string; quote: string } | null = null;
  const showIn = (page: ClovPage) => {
    if (!wanted || !page.show || page.docId !== wanted.docId) return;
    const { quote } = wanted;
    wanted = null;
    setTimeout(() => page.show?.(quote), IN_FRONT_MS);
  };
  const listeners = new Set<() => void>();
  const set = (next: Map<string, ClovPage>) => { pages = next; listeners.forEach(run => run()); };
  return {
    pages: () => pages,
    subscribe: (run: () => void) => { listeners.add(run); return () => { listeners.delete(run); }; },
    add: (page: ClovPage) => {
      set(new Map(pages).set(page.id, page));
      showIn(page);
      return () => {
        if (pages.get(page.id) !== page) return;
        const rest = new Map(pages);
        rest.delete(page.id);
        set(rest);
      };
    },
    show: (docId: string, quote: string) => {
      wanted = { docId, quote };
      const page = [...pages.values()].find(one => one.docId === docId && one.show);
      if (page) showIn(page);
    },
    ask: (ask: ClovAsk, page: string) => onAsk?.(ask, page),
    answerWith: (run: OnAsk) => {
      onAsk = run;
      return () => { if (onAsk === run) onAsk = null; };
    },
  };
}

type Desk = ReturnType<typeof createDesk>;
const DeskContext = React.createContext<Desk | null>(null);

export function ClovDesk({ children }: { children: React.ReactNode }) {
  const [desk] = React.useState(createDesk);
  return <DeskContext.Provider value={desk}>{children}</DeskContext.Provider>;
}

const NONE: Pages = new Map();
const never = () => () => {};

/** The pages that have said what they are, and ways to answer and ask them. */
export function useClovDesk(): { pages: Pages; answerWith: Desk["answerWith"] | null; show: Desk["show"] | null } {
  const desk = React.useContext(DeskContext);
  const pages = React.useSyncExternalStore(desk?.subscribe ?? never, desk?.pages ?? (() => NONE), () => NONE);
  return { pages, answerWith: desk?.answerWith ?? null, show: desk?.show ?? null };
}

/** Tell Clov of this page while it is here (null: not ready yet). Returns how
 *  it asks Clov about a passage. */
export function useClovPage(page: ClovPage | null): (ask: ClovAsk) => void {
  const desk = React.useContext(DeskContext);
  const latest = useLatest(page);
  const { id, docId, view, name } = page ?? {};
  const takes = !!page?.insert;
  const waiting = page?.waiting ?? 0;
  const shows = !!page?.show;
  React.useEffect(() => {
    if (!desk || !id || !docId || !view) return;
    return desk.add({
      id, docId, view, name: name ?? "",
      text: () => latest.current?.text?.() ?? "",
      waiting,
      ...(takes ? {
        insert: (m, at) => latest.current?.insert?.(m, at),
        insertBlock: (block, at) => latest.current?.insertBlock?.(block, at),
        aim: at => latest.current?.aim?.(at) ?? false,
        suggest: edits => latest.current?.suggest?.(edits),
        settle: accept => latest.current?.settle?.(accept),
      } satisfies Partial<ClovPage> : {}),
      show: shows ? quote => latest.current?.show?.(quote) : undefined,
    });
  }, [desk, id, docId, view, name, takes, shows, waiting, latest]);
  return React.useCallback(ask => { if (id) desk?.ask(ask, id); }, [desk, id]);
}
