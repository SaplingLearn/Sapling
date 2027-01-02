"use client";
/**
 * Clov, one for the whole screen, in its bottom right corner. The conversation
 * floats over the page with no panel behind it: between the bubbles the page
 * can be seen and clicked. It follows the student from tab to tab, reads what
 * is on the screen, and makes room when they go back to the page.
 */
import React from "react";

import { useUser } from "@/context/UserContext";
import { cn } from "@/lib/cn";
import type { ClovEdit, ClovLink } from "@/lib/clovApi";
import { useIsMobile } from "@/lib/useIsMobile";

import { Glyph as Mark } from "../library/primitives";
import { useToast } from "../ToastProvider";
import { Sheet } from "../ui/Sheet";
import { Glyph } from "../workspace/icons";
import { usePane } from "../workspace/WorkspaceContext";
import { aboutLine, ANSWER, ClovBubble, Typing } from "./ClovBubble";
import { ClovComposer } from "./ClovComposer";
import { useClovDesk, type ClovPage, type Point } from "./clovDesk";
import { useCarry } from "./useCarry";
import { useClovKey, useClovMode } from "./useClovMode";
import { useClovSources, type ClovTab } from "./useClovSources";
import { useClovThread, type ClovMessage } from "./useClovThread";

/** How long a new answer shows in more of its length before it is cut short. */
const FRESH_MS = 6000;

const SUGGESTIONS = {
  both: ["What's missing from my notes?", "Do my notes match the document?", "Explain the difficult parts", "Quiz me on this"],
  notes: ["Explain the difficult parts", "How can I improve these notes?", "What's missing from my notes?", "Quiz me on this"],
  original: ["Summarize the main points", "Explain the difficult parts", "What should I remember from this?", "Quiz me on this"],
  library: ["What should I study first?", "Which documents belong together?"],
};

function suggestionsFor(chosen: ClovTab[]): string[] {
  const has = (view: ClovTab["view"]) => chosen.some(tab => tab.view === view);
  if (has("notes") && has("original")) return SUGGESTIONS.both;
  return has("notes") ? SUGGESTIONS.notes : has("original") ? SUGGESTIONS.original : SUGGESTIONS.library;
}

const aboutOf = (chosen: ClovTab[]) => (
  chosen.length ? chosen.map(({ name, view }) => ({ name, view })) : [{ name: "Library", view: "library" as const }]
);

function Opening({ chosen, onAsk }: { chosen: ClovTab[]; onAsk: (text: string) => void }) {
  return (
    <>
      <p className={cn(ANSWER, "m-0 py-3 px-4 text-pretty")}>
        Ask me about {aboutLine(aboutOf(chosen))}.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {suggestionsFor(chosen).map(text => (
          <button
            key={text} type="button" onClick={() => onAsk(text)}
            className="pointer-events-auto min-h-9 py-1.5 px-3 border border-border rounded-md bg-bg-panel shadow-sm text-md font-semibold text-ink-800 text-left [font-family:inherit] cursor-pointer hover:bg-moss-25 hover:border-brand-forest-bright"
          >{text}</button>
        ))}
      </div>
    </>
  );
}

/** The latest answer, cut short, beside the button. */
function Peek({ text, busy, fresh, onOpen, onHide }: {
  text: string; busy: boolean; fresh: boolean; onOpen: () => void; onHide: () => void;
}) {
  if (busy) return <div className={cn(ANSWER, "py-3 px-4")}><Typing /></div>;
  return (
    <div data-testid="clov-peek" className={cn(ANSWER, "[animation:sapSlideUp_var(--dur)_var(--ease)_both] max-w-80 flex items-start")}>
      <button type="button" onClick={onOpen} className="min-w-0 py-2.5 pl-3.5 pr-1 border-0 bg-transparent text-base text-ink-800 text-left [font-family:inherit] cursor-pointer">
        <span className="sr-only">Show the conversation. Clov said: </span>
        <span className={cn("text-pretty", fresh ? "line-clamp-6" : "line-clamp-2")}>{text}</span>
      </button>
      <button type="button" onClick={onHide} aria-label="Hide this answer" className="m-1 size-7 shrink-0 grid place-items-center border-0 rounded-sm bg-transparent text-ink-600 cursor-pointer hover:bg-bg-subtle">
        <Glyph of="close" />
      </button>
    </div>
  );
}

/** The notes on the page a reply can go into, the ones being worked in first. */
function intoOf(m: ClovMessage, pages: ReadonlyMap<string, ClovPage>, screen: string[]): ClovPage | undefined {
  const open = screen.flatMap(id => pages.get(id) ?? []).filter(page => page.insert);
  return m.rewriteOn ? open.find(page => page.id === m.rewriteOn) : open[0];
}

/** Hand suggested changes to the notes they are about. */
function suggestIn(pages: ReadonlyMap<string, ClovPage>, edits: ClovEdit[] = []): void {
  for (const docId of new Set(edits.map(edit => edit.document_id))) {
    [...pages.values()].find(page => page.docId === docId && page.suggest)
      ?.suggest?.(edits.filter(edit => edit.document_id === docId));
  }
}

/** The changes that wait for the student; the last answer that suggested any
 *  has the buttons for all of them. */
function undecidedIn(pages: ReadonlyMap<string, ClovPage>, messages: ClovMessage[]) {
  const undecided = [...pages.values()].filter(page => page.waiting);
  const waiting = undecided.reduce((sum, page) => sum + (page.waiting ?? 0), 0);
  const last = messages.findLast(m => m.edits?.length);
  return {
    waitingFor: (m: ClovMessage) => (m === last ? waiting : 0),
    settle: (accept: boolean) => undecided.forEach(page => page.settle?.(accept)),
  };
}

/** What is being carried, at the pointer. */
function Carried({ at, over }: { at: Point | null; over: boolean }) {
  return at && (
    <div data-testid="clov-carried" data-carried="" className="peer fixed z-40 pointer-events-none py-1.5 px-3 border border-border-strong rounded-md bg-bg-panel shadow-lg text-md font-semibold text-ink-800" style={{ left: at.x + 12, top: at.y + 12 }}>
      {over ? "Let go to add it here" : "Drag it onto your notes"}
    </div>
  );
}

/** How an answer's link goes to the words in the original; undefined without
 *  the workspace, where originals cannot be opened. */
function useShowWords(before: () => void): ((link: ClovLink) => void) | undefined {
  const { workspace } = usePane();
  const { show } = useClovDesk();
  return workspace ? ({ document_id, quote }) => {
    before();
    workspace.open(document_id, "original");
    show?.(document_id, quote);
  } : undefined;
}

export interface ClovProps {
  /** Every open document; without the workspace, the page there is. */
  tabs?: ClovTab[];
  /** The ids on the screen, the one being worked in first. */
  screen?: string[];
}

export function Clov({ tabs, screen }: ClovProps) {
  const { userId } = useUser();
  const phone = useIsMobile();
  const toast = useToast();
  const { pages, answerWith } = useClovDesk();
  const open = tabs ?? [...pages.values()];
  const shown = screen ?? open.map(tab => tab.id);
  const sources = useClovSources(open, shown);

  const rootRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  /** Where the student was before Clov. */
  const back = React.useRef<HTMLElement | null>(null);

  const [text, setText] = React.useState("");
  const [passage, setPassage] = React.useState<string | null>(null);
  const [fresh, setFresh] = React.useState(false);

  const thread = useClovThread({
    userId,
    reads: () => ({
      about: aboutOf(sources.chosen),
      sources: sources.chosen.map(({ id, docId, view }) => ({
        document_id: docId, view, notes: view === "notes" ? pages.get(id)?.text?.() ?? null : null,
        editable: !!pages.get(id)?.suggest,
      })),
    }),
    onAnswer: answer => {
      suggestIn(pages, answer.edits);
      if (answer.crisisSupport) { setMode("open"); return; }
      setMode(was => (was === "open" ? was : "peek"));
      setFresh(true);
    },
  });
  const { messages, busy, ask } = thread;
  const answer = messages.findLast(m => m.role === "ai");
  const { mode, setMode, fade } = useClovMode({
    rootRef, drafting: !!text.trim(), holds: phone || !!messages.at(-1)?.crisisSupport, says: busy || !!answer?.text,
  });
  // The sheet covers the page that is to be looked at.
  const onShow = useShowWords(() => { if (phone) setMode("rest"); });
  React.useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(false), FRESH_MS);
    return () => clearTimeout(timer);
  }, [fresh]);

  const show = React.useCallback(() => {
    const at = document.activeElement;
    if (at instanceof HTMLElement && at !== document.body && !rootRef.current?.contains(at)) back.current = at;
    setMode("open");
  }, [setMode]);
  /** To the page, as it was left. */
  const leave = (to: "peek" | "rest") => {
    // A support card is never cut short: it goes only when it is closed.
    if (to === "peek" && !messages.at(-1)?.crisisSupport) fade(); else setMode("rest");
    if (back.current?.isConnected && !back.current.closest("[inert]")) back.current.focus({ preventScroll: true });
    else buttonRef.current?.focus();
  };
  const isOpen = mode === "open";
  useClovKey(() => {
    if (!isOpen) show();
    else if (rootRef.current?.contains(document.activeElement)) leave("peek");
    else inputRef.current?.focus();
  });

  // Opened, or given a passage: the caret is in the box.
  React.useEffect(() => {
    if (isOpen) inputRef.current?.focus({ preventScroll: true });
  }, [isOpen, passage]);
  // Every new turn is in sight, as in any chat.
  React.useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [isOpen, messages.length, busy]);

  React.useEffect(() => answerWith?.(({ quote, message, rewrite }, page) => {
    show();
    if (message) ask(message, { quote, rewriteOn: rewrite ? page : undefined });
    else setPassage(quote);
  }), [answerWith, ask, show]);

  const send = () => {
    if (!ask(text, { quote: passage })) return;
    setText("");
    setPassage(null);
  };

  const openChat = async (chatId: string) => {
    if (await thread.open(chatId)) inputRef.current?.focus();
    else toast.error("This chat could not be opened. It may have been deleted.");
  };

  const { at: carried, over, carry } = useCarry(shown.flatMap(id => pages.get(id) ?? []));
  const { waitingFor, settle } = undecidedIn(pages, messages);

  const turns = (
    <>
      {messages.length === 0 && !busy && <Opening chosen={sources.chosen} onAsk={question => ask(question, { quote: passage })} />}
      {messages.map((m, i) => {
        const about = m.about && aboutLine(m.about);
        const before = messages.slice(0, i).findLast(one => one.about)?.about;
        const into = m.role === "ai" ? intoOf(m, pages, shown) : undefined;
        return (
          <ClovBubble
            key={i} m={m} about={before && aboutLine(before) === about ? undefined : about}
            into={into} carry={carry} onShow={onShow}
            waiting={waitingFor(m)} onSettle={settle}
          />
        );
      })}
      {busy && <div className={cn(ANSWER, "py-3 px-4")}><Typing /></div>}
    </>
  );
  const composer = (
    <ClovComposer
      inputRef={inputRef} value={text} onChange={setText} quote={passage} onUnquote={() => setPassage(null)}
      busy={busy} sources={sources} onSend={send}
      chats={{ current: thread.chatId, onOpen: openChat, onNew: messages.length ? thread.clear : undefined, onGone: thread.clear }}
    />
  );

  return (
    <div
      ref={rootRef}
      data-sap-surface=""
      data-testid="clov"
      onKeyDown={e => {
        if (e.key !== "Escape" || e.defaultPrevented || !isOpen || !rootRef.current?.contains(e.target as Node)) return;
        e.stopPropagation();
        leave("peek");
      }}
      className="absolute inset-0 z-32 p-5 max-md:p-3 pointer-events-none flex flex-col justify-end items-end gap-2.5"
    >
      <Carried at={carried} over={over} />
      {/* Said once, however much of Clov shows. */}
      <p role="status" className="sr-only">{answer?.text ? `Clov: ${answer.text}` : ""}</p>
      {isOpen && !phone && (
        <div
          ref={listRef} role="region" aria-label="Conversation with Clov" tabIndex={0} data-testid="clov-thread"
          className="peer-data-carried:opacity-30 w-100 max-w-full max-h-[60%] pt-6 overflow-y-auto overscroll-contain [scrollbar-width:none] [mask-image:linear-gradient(transparent,black_calc(var(--spacing)*6))] outline-none focus-visible:[mask-image:none] flex flex-col gap-2.5 *:shrink-0"
        >{turns}</div>
      )}
      <div className={cn("max-w-full flex items-end gap-2.5", isOpen && !phone && "w-114")}>
        {isOpen && !phone ? composer : mode === "peek" && (
          <Peek text={answer?.text ?? ""} busy={busy} fresh={fresh} onOpen={show} onHide={() => leave("rest")} />
        )}
        <button
          ref={buttonRef} type="button" data-testid="clov-button"
          onClick={() => { if (isOpen) leave("rest"); else show(); }}
          title={isOpen ? "Close Clov" : "Ask Clov (Alt+C)"} aria-label={isOpen ? "Close Clov" : "Ask Clov"} aria-expanded={isOpen}
          className="pointer-events-auto size-12 shrink-0 grid place-items-center border border-sap-200 rounded-lg bg-leaf-50 text-brand-forest shadow-md cursor-pointer hover:bg-sap-100"
        >
          <Mark name="clov" size={26} fill="var(--brand-forest)" />
        </button>
      </div>
      {phone && (
        <Sheet open={isOpen} onClose={() => leave("rest")} title="Ask Clov" initialFocusRef={inputRef} testid="clov-sheet">
          <div data-sap-surface="" className="h-full flex flex-col gap-3">
            <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2.5 *:shrink-0">{turns}</div>
            <div className="shrink-0 flex">{composer}</div>
          </div>
        </Sheet>
      )}
    </div>
  );
}
