"use client";
/**
 * Ask Clov, beside notes or an original: the 440px panel on the right, and the button that brings it
 * back once it is closed.
 *
 * The panel does not unmount when it closes — its width animates to zero and
 * its contents fade, so the toolbar beside it can be squeezed on the same
 * curve. Its collapsed state is remembered across visits.
 */
import React from "react";

import { Glyph } from "../library/primitives";
import { CrisisSupportCard } from "../safety/CrisisSupportCard";
import { canAct, SUGGESTIONS, type ClovAbout, type ClovChat, type ClovMessage } from "@/lib/notes/useClovChat";
import { cn } from "@/lib/cn";

import { usePane } from "../workspace/WorkspaceContext";


export interface ClovPanelProps {
  open: boolean;
  onToggle: () => void;
  /** What the page beside it is. */
  about: ClovAbout;
  docTitle: string;
  chat: ClovChat;
  /** Put a reply into the notes; `forRewrite` replaces the quoted passage.
   *  Absent beside an original, which nothing can be added to. */
  onInsert?: (m: ClovMessage) => void;
}

const WORDS: Record<ClovAbout, { hint: string; ask: string; label: string }> = {
  notes: {
    hint: ", or select text in your notes to ask about that part",
    ask: "Ask about these notes, or how to improve them…",
    label: "Ask Clov about your notes",
  },
  original: { hint: "", ask: "Ask about this document…", label: "Ask Clov about this document" },
};

/** Clov's mark, the one glyph this panel repeats. */
function ClovMark({ size }: { size: number }) {
  return <Glyph name="clov" size={size} fill="var(--brand-forest)" />;
}

/** The three bouncing dots shown while a reply is on its way. */
function Typing() {
  return (
    <span className="inline-flex gap-1 py-2 px-0">
      {[0, 1, 2].map(i => (
        <span key={i} className="w-1.5 h-1.5 rounded-[50%] bg-brand-forest-bright" style={{ animation: `sapDot calc(var(--dur-slower) * 2) calc(var(--dur-fast) * ${i}) infinite ease-in-out` }} />
      ))}
    </span>
  );
}

function EmptyState({
  about, docTitle, onAsk,
}: {
  about: ClovAbout;
  docTitle: string;
  onAsk: (text: string) => void;
}) {
  return (
    <div className="my-auto mx-0 flex flex-col items-center gap-3.5 text-center">
      <span className="w-16 h-16 rounded-[50%] bg-leaf-50 grid place-items-center">
        <ClovMark size={32} />
      </span>
      <span className="font-serif text-2xl font-semibold">
        Hi, I&apos;m Clov. How can I help?
      </span>
      <span className="max-w-80 text-base text-text-muted text-pretty">
        Ask about anything in {docTitle}{WORDS[about].hint}.
      </span>
      <div className="flex flex-col items-stretch gap-2 w-full mt-2">
        {SUGGESTIONS[about].map(s => (
          <button
            key={s}
            className="sapHoverSuggest flex items-center justify-between gap-2.5 h-11.5 py-0 px-4 border border-border rounded-md [background:var(--bg-panel)] text-ink-800 [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-base font-semibold text-left cursor-pointer"
            onClick={() => onAsk(s)}
          >
            <span>{s}</span>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M4 2l4 4-4 4" fill="none" stroke="var(--text-muted)" strokeWidth="1.8"
                strokeLinecap="round" strokeLinejoin="round"
              />
            </svg>
          </button>
        ))}
      </div>
    </div>
  );
}

function Message({
  m, index, onInsert, copied, onCopy,
}: {
  m: ClovMessage;
  index: number;
  onInsert?: (m: ClovMessage) => void;
  copied: number | null;
  onCopy: (index: number, text: string) => void;
}) {
  if (m.role === "user") {
    return (
      <div className="self-end max-w-[86%] flex flex-col items-end gap-1.5">
        {m.quote && (
          <span className="max-w-full py-1.5 px-2.5 border-l-3 border-l-sap-300 font-serif text-base italic text-ink-600 [display:-webkit-box] [-webkit-line-clamp:3] [-webkit-box-orient:vertical] overflow-hidden">“{m.quote}”</span>
        )}
        <span className="py-2.5 px-3.5 rounded-[var(--r-lg)_var(--r-lg)_var(--r-xs)_var(--r-lg)] bg-leaf-50 text-ink-800 text-base whitespace-pre-wrap text-pretty">{m.text}</span>
      </div>
    );
  }

  const reply = m.text && (
    <div className="flex gap-3 items-start">
      <span className="w-7.5 h-7.5 shrink-0 rounded-[50%] bg-leaf-50 grid place-items-center">
        <ClovMark size={16} />
      </span>
      <div className="flex-1 min-w-0 flex flex-col gap-2">
        <span className="text-base leading-[1.6] text-ink-800 whitespace-pre-wrap text-pretty">{m.text}</span>
        {canAct(m) && (
          <div className="flex gap-1.5">
            {onInsert && <button
              className="sapHoverTint inline-flex items-center gap-1.5 h-8 py-0 px-3 border border-sap-200 rounded-md bg-sap-50 text-brand-forest [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-md font-bold cursor-pointer"
              onClick={() => onInsert(m)}
            >{m.forRewrite ? "Replace Selection" : "Add to Notes"}</button>}
            <button
              className="sapHoverWarmerInk h-8 py-0 px-3 border-0 rounded-md [background:transparent] text-text-muted [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-md font-semibold cursor-pointer"
              onClick={() => onCopy(index, m.text)}
            >{copied === index ? "Copied" : "Copy"}</button>
          </div>
        )}
      </div>
    </div>
  );
  if (!m.crisisSupport) return reply;
  // Sapling speaking, not Clov: a card of its own, above any reply.
  return (
    <>
      <CrisisSupportCard support={m.crisisSupport} />
      {reply}
    </>
  );
}

/**
 * Focus `ref` when the panel turns to `when`, if the focus was in what that put
 * out of reach. Not when it was elsewhere: the page loading with the panel as it
 * was left, or closing it to make room for a second tab. A layout effect, so
 * what was pressed still has the focus.
 */
function useHandOff(ref: React.RefObject<HTMLElement | null>, open: boolean, when: boolean) {
  const was = React.useRef(open);
  React.useLayoutEffect(() => {
    const pressed = !!document.activeElement?.closest("[inert]");
    if (was.current !== open && open === when && pressed) ref.current?.focus();
    was.current = open;
  }, [ref, open, when]);
}

/** The button that opens the panel, shown only while it is closed. It goes in the
 *  top right corner of what is under the page's bar. */
export function ClovButton({ open, onToggle }: {
  open: boolean;
  onToggle: () => void;
}) {
  const ref = React.useRef<HTMLButtonElement>(null);
  useHandOff(ref, open, false);
  // `size-10`, not `h-10`: a browser extension was found giving that name 10% of
  // the height, which took the button's tile away here and stretched it elsewhere.
  return (
    <button
      ref={ref}
      inert={open}
      onClick={onToggle}
      title="Ask Clov"
      aria-label="Show Ask Clov"
      aria-expanded={open}
      data-testid="notes-clov-open"
      style={{ transition: `opacity var(--dur) ease ${open ? "0ms" : "var(--dur)"}, `
          + `transform var(--dur) var(--ease) ${open ? "0ms" : "var(--dur)"}, `
          + "background var(--dur-fast)" }}
      className={cn("sapHoverTintStrong", "absolute top-3 right-5 z-6 size-10 grid place-items-center border-0 rounded-md bg-leaf-50 text-brand-forest cursor-pointer", open ? "opacity-0" : "opacity-100", open ? "pointer-events-none" : "pointer-events-auto", open ? "[transform:scale(0.6)]" : "[transform:scale(1)]")}
    >
      <Glyph name="clov" size={22} fill="var(--brand-forest)" />
    </button>
  );
}

export function ClovPanel(props: ClovPanelProps) {
  const { open, onToggle, about, docTitle, chat, onInsert } = props;
  const { messages, busy, input, quote } = chat;
  const { half } = usePane();

  /** Which message was just copied, so its button can say so. */
  const [copied, setCopied] = React.useState<number | null>(null);
  const onCopy = (index: number, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopied(index);
    setTimeout(() => setCopied(null), 1500);
  };

  const listRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLTextAreaElement>(null);

  // Every new turn scrolls to the bottom, as a chat should.
  React.useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy]);

  const hideRef = React.useRef<HTMLButtonElement>(null);
  useHandOff(hideRef, open, true);

  // A selection sent from the editor lands here with the caret in the box.
  React.useEffect(() => {
    if (quote) inputRef.current?.focus();
  }, [quote]);

  return (
    <aside
      aria-label="Ask Clov"
      // Closed it is still here, at no width, and nothing in it can be reached.
      inert={!open}
      data-testid="notes-clov"
      className={cn("[animation:sapFadeIn_var(--dur-slow)_var(--ease)_var(--notes-arrive)_both] shrink-0 overflow-hidden bg-bg-panel [transition:width_var(--dur-slow)_var(--ease),_border-color_var(--dur-slow)]", open ? "w-110" : "w-0", open ? "border-l border-l-border" : "border-l border-l-transparent",
        // On a phone it covers the document: beside it there is no room for one.
        about === "original" && "max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-20 max-md:max-w-full",
        // Nor is there in half of the page.
        half && "absolute inset-y-0 right-0 z-20 max-w-full", half && open && "shadow-lg")}
    >
      <div className={cn("w-110 h-full flex flex-col", about === "original" && "max-md:w-full", half && "max-w-full", open ? "opacity-100" : "opacity-0", open ? "[transition:opacity_var(--dur)_ease_var(--dur-fast)]" : "[transition:opacity_var(--dur)_ease_0ms]")}>
        <div className="h-15 shrink-0 flex items-center justify-between pt-0 pr-5 pb-0 pl-3">
          <div className="flex items-center gap-1.5">
            <button
              ref={hideRef}
              className="sapHoverClov w-9 h-9 grid place-items-center border-0 rounded-md [background:transparent] text-ink-600 cursor-pointer"
              onClick={onToggle}
              title="Hide Ask Clov"
              aria-label="Hide Ask Clov"
              aria-expanded={open}
            >
              <svg
                width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                strokeWidth="1.6" aria-hidden="true"
              >
                <rect x="2.5" y="3" width="15" height="14" rx="2.5" />
                <path d="M12.5 3v14" />
                <path d="M6 7.5L8.5 10 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <span className="font-serif text-xl font-semibold">
              Ask Clov
            </span>
          </div>
          {messages.length > 0 && (
            <button
              className="sapHoverWarmerInk h-8 py-0 px-2.5 border-0 rounded-sm [background:transparent] text-text-muted [font-family:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] [line-height:inherit] text-md font-semibold cursor-pointer"
              onClick={chat.clear}
            >New Chat</button>
          )}
        </div>

        <div
          ref={listRef}
          data-chatlist=""
          className="flex-1 min-h-0 overflow-y-auto pt-1 px-6 pb-4 flex flex-col gap-4.5"
        >
          {messages.length === 0 && !busy
            ? <EmptyState about={about} docTitle={docTitle} onAsk={text => chat.ask(text)} />
            : messages.map((m, i) => (
              <Message
                key={i}
                m={m}
                index={i}
                onInsert={onInsert}
                copied={copied}
                onCopy={onCopy}
              />
            ))}
          {busy && (
            <div className="flex gap-3 items-center">
              <span className="w-7.5 h-7.5 shrink-0 rounded-[50%] bg-leaf-50 grid place-items-center">
                <ClovMark size={16} />
              </span>
              <Typing />
            </div>
          )}
        </div>

        <div className="shrink-0 pt-2 px-5 pb-3.5">
          <div className="flex flex-col gap-2 pt-1.5 pr-1.5 pb-1.5 pl-3.5 border border-border-strong rounded-lg bg-sidenav-fg [box-shadow:var(--shadow-md)]">
            {quote && (
              <div className="flex items-start gap-2 py-2 px-2.5 rounded-md bg-ink-50">
                <span className="flex-1 min-w-0 font-serif text-base italic text-ink-600 [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical] overflow-hidden">“{quote}”</span>
                <button
                  className="sapHoverAsh w-5.5 h-5.5 shrink-0 grid place-items-center border-0 rounded-sm [background:transparent] text-text-muted cursor-pointer"
                  onClick={() => chat.setQuote(null)}
                  aria-label="Remove selected text"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <path
                      d="M2 2l6 6M8 2L2 8" stroke="currentColor" strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            )}
            <div className="flex items-end gap-2.5">
              <textarea
                ref={inputRef}
                data-testid="notes-clov-input"
                value={input}
                onChange={e => chat.setInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); chat.send(); }
                }}
                rows={1}
                placeholder={quote
                  ? "Ask about the selected text…"
                  : WORDS[about].ask}
                aria-label={WORDS[about].label}
                className="flex-1 min-w-0 resize-none border-0 outline-none bg-transparent [font-family:inherit] [font-weight:inherit] [font-style:inherit] [font-variant:inherit] [font-stretch:inherit] text-base leading-[1.5] text-ink-800 py-1.5 px-0 max-h-35 [field-sizing:content]"
              />
              <button
                onClick={chat.send}
                aria-label="Send"
                data-testid="notes-clov-send"
                className={cn("w-9 h-9 shrink-0 grid place-items-center border-0 rounded-md text-sidenav-fg cursor-pointer", input.trim() && !busy ? "bg-brand-forest" : "bg-sap-200")}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                  <path
                    d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor"
                    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
