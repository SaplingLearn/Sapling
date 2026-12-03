"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Icon } from "../Icon";
import { CHAT_MESSAGE_MAX } from "@/lib/inputLimits";
import { CrisisSupportCard } from "../safety/CrisisSupportCard";
import type { CrisisSupport } from "@/lib/crisisSupport";
import { cn } from "@/lib/cn";
import type { MarkdownProfile } from "./inertMarkdown";
import { MATERIALS_GROUNDED_HINT, MATERIALS_GROUNDED_LABEL } from "@/lib/loopTrustChrome";
import styles from "./ChatPanel.module.css";

// MarkdownChat statically imports mermaid, katex, highlight.js, and the
// remark/rehype stack. Static-importing it from a client component still
// pulls those modules through next.config.ts → transpilePackages, which
// bloats the OpenNext worker bundle on Cloudflare. Lazy-load with
// ssr:false so the heavy markdown stack is a separate client chunk.
const MarkdownChat = dynamic(
  () => import("./MarkdownChat").then((m) => m.MarkdownChat),
  { ssr: false, loading: () => null },
);

export type ChatRole = "user" | "assistant";

/** What a tutor tool call means to the student, keyed by the tool's wire
 *  name (the stream's `progress` step; agents/chat_tutor.py registers them).
 *  null for a step with nothing worth saying, so "Thinking…" stays. */
export function tutorStepLabel(step: string): string | null {
  switch (step) {
    case "search_course_materials":
      return "Searching your course materials…";
    case "read_graph_neighborhood":
    case "read_concepts_for_user":
    case "read_user_progress_tool":
      return "Checking your progress…";
    case "read_session_history_tool":
      return "Reviewing this conversation…";
    case "update_mastery_tool":
    case "apply_graph_update_tool":
      return "Updating your knowledge graph…";
    default:
      return null;
  }
}
export interface ChatMsg {
  id: string;
  role: ChatRole;
  content: string;
  loading?: boolean;
  /** Replaces the "Thinking…" placeholder while `loading` — what the tutor
   *  is doing before its first word (see `tutorStepLabel`). */
  loadingLabel?: string;
  /** ADR 0020: the turn was stopped or failed mid-stream. The partial text
   *  stays in `content` (possibly empty when stopped pre-token); the bubble
   *  renders an "Interrupted" marker and — when `retryText` is set — a Retry
   *  action. Nothing was persisted server-side for such a turn (routes
   *  persist only on completion), so Retry is a plain re-send. */
  interrupted?: boolean;
  /** The user text that produced this (interrupted) turn — what Retry re-sends. */
  retryText?: string;
  /** docs/safety/crisis-support.md: the backend answered this turn with the
   *  crisis-support card instead of a tutor reply. Rendered as the calm card,
   *  never as a tutor bubble; `content` keeps the same copy as text. */
  crisisSupport?: CrisisSupport;
  /** Shown elsewhere on screen right now (the learning loop's check card shows
   *  its pose and hint): the row stays in the log — announced when it arrives
   *  and read in order — but is not painted, so nothing renders twice. Clearing
   *  the flag only paints it: no node is added, so nothing is announced again. */
  visuallyHidden?: boolean;
  /** The student's message arrived with its page (a session started from a
   *  page fades in whole): it does not rise out of the composer as well. */
  still?: boolean;
  /** W4.3: this turn's prompt included the student's course passages — calm
   *  "Grounded in your materials" chrome (no cite list; loop teach only). */
  materialsGrounded?: boolean;
}

interface ChatPanelProps {
  messages: ChatMsg[];
  onSend: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  // Optional seed for the input. Bump `draftSeedKey` to apply.
  draftSeed?: string;
  draftSeedKey?: number;
  /** Assistant text arriving token-by-token; null/undefined = not streaming.
   *  Empty string = stream open but no token yet (shows the typing affordance).
   *  Rendered as a live bubble below the settled messages, then replaced by
   *  the real message once the `done` event lands. */
  streamingText?: string | null;
  /** Abort the in-flight turn. Shown only while streaming. */
  onStop?: () => void;
  /** Re-dispatch an interrupted turn (ADR 0020). Receives the interrupted
   *  message; Learn re-sends its `retryText` after dropping the failed pair. */
  onRetry?: (m: ChatMsg) => void;
  /** The composer's textarea, for a parent that moves keyboard focus to it. */
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  /** Content the log carries after a message (an answered check card under
   *  the turn that posed it). */
  afterMessage?: (m: ChatMsg) => React.ReactNode;
  /** The end of the log: the open card and the action rows under the latest turn. */
  tail?: React.ReactNode;
  /** The composer's "+": where material is added (the Library). */
  attachHref?: string;
  /** A muted line over the composer. */
  note?: string | null;
  /** What is typed in the composer, as it is typed (a written answer's draft). */
  onDraft?: (text: string) => void;
  /** The composer's cap: the server's bound on what it is for (a chat message by default). */
  maxLength?: number;
  /** The id of what describes the composer (the open question a written
   *  answer is typed for). */
  describedBy?: string;
  /** Which markdown a tutor turn may use (`inertMarkdown.tsx`). "rich" (the
   *  default) for every host but the learning loop, whose transcript repeats
   *  class material verbatim from code — a check pose, an H2 passage, a worked
   *  sibling, a reference — and so is drawn "inert" (Z08). */
  markdown?: MarkdownProfile;
}

export function ChatPanel({
  messages,
  onSend,
  disabled,
  placeholder = "Ask or respond…",
  draftSeed,
  draftSeedKey,
  streamingText,
  onStop,
  onRetry,
  composerRef,
  afterMessage,
  tail,
  attachHref,
  note,
  onDraft,
  maxLength = CHAT_MESSAGE_MAX,
  describedBy,
  markdown = "rich",
}: ChatPanelProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const isStreaming = streamingText !== null && streamingText !== undefined;
  const hasTail = !!tail;

  // Whether the student is reading the latest turn: then the log stays pinned
  // to it when its box resizes (a card appearing or growing at its end); scrolled
  // up to read history, it is left alone.
  const pinned = useRef(true);
  const lastTop = useRef(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    pinned.current = true;
  }, [messages, streamingText]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (pinned.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    for (const child of Array.from(el.children)) ro.observe(child);
    return () => ro.disconnect();
    // Observed again when the log gains a row: a child that arrives after the
    // first render (the action row under a resumed session's last turn) was
    // never watched, so what grew inside it (a note, a card) stayed below the fold.
  }, [messages.length, isStreaming, hasTail]);

  const runs = avatarRuns(messages);
  const rows = messages.map((msg, i) => (
    <React.Fragment key={msg.id}>
      <Message m={msg} avatar={runs.first[i]} onRetry={onRetry} markdown={markdown} />
      {afterMessage?.(msg)}
    </React.Fragment>
  ));

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Focusable (tabIndex 0): the log scrolls on its own, and a scrolling
          region must be reachable from the keyboard (WCAG 2.1.1) — the arrow
          keys then scroll the history. */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          // Only scrolling UP lets go of the latest turn. A scroll that moves
          // down but stops short of the end (focus moving to a row the log
          // just grew) is not the student reading history: the log stays
          // pinned and the resize that follows brings the end into view.
          const el = e.currentTarget;
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 8) pinned.current = true;
          else if (el.scrollTop < lastTop.current) pinned.current = false;
          lastTop.current = el.scrollTop;
        }}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-atomic="false"
        aria-label="Conversation"
        data-testid="tutor-messages"
        tabIndex={0}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[var(--tutor-gutter,var(--sp-16))] py-8 outline-none"
      >
        {rows}
        {isStreaming && (
          // Reuse Message exactly as settled assistant messages do, so a
          // streaming reply never styles differently from a finished one. The
          // log already declares role="log" aria-live="polite", so this
          // bubble's appearance is announced without a nested live region.
          <Message
            key="streaming"
            markdown={markdown}
            avatar={!runs.endsOnTutor}
            m={{ id: "streaming", role: "assistant", content: streamingText, loading: streamingText === "" }}
          />
        )}
        {tail && <div data-testid="chat-footer" className="flex flex-col gap-4">{tail}</div>}
      </div>
      <ChatInputBar
        onSend={onSend}
        disabled={disabled || isStreaming}
        placeholder={placeholder}
        draftSeed={draftSeed}
        draftSeedKey={draftSeedKey}
        streaming={isStreaming}
        onStop={onStop}
        composerRef={composerRef}
        attachHref={attachHref}
        note={note}
        onDraft={onDraft}
        maxLength={maxLength}
        describedBy={describedBy}
      />
    </div>
  );
}

/** Which tutor turns carry the avatar: the first of each run (Chat.dc.html
 *  `m.first`); a row that is not painted neither breaks nor starts a run. */
function avatarRuns(messages: readonly ChatMsg[]): { first: boolean[]; endsOnTutor: boolean } {
  let prev = false;
  const first = messages.map((msg) => {
    const tutor = msg.role === "assistant" && !msg.crisisSupport;
    const starts = tutor && !prev;
    if (!msg.visuallyHidden) prev = tutor;
    return starts;
  });
  return { first, endsOnTutor: prev };
}

/** A card or an action row under a tutor turn, lined up with its bubble
 *  (Chat.dc.html `.x-ind`: past the 32px avatar and its 12px gap). */
export function ChatIndent({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  return <div className={cn("box-border pl-11", !wide && "max-w-[85%]")}>{children}</div>;
}

interface ChatInputBarProps {
  onSend: (text: string) => void;
  disabled?: boolean;
  placeholder: string;
  draftSeed?: string;
  draftSeedKey?: number;
  streaming?: boolean;
  onStop?: () => void;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  attachHref?: string;
  note?: string | null;
  onDraft?: (text: string) => void;
  maxLength: number;
  describedBy?: string;
}

const ChatInputBar = React.memo(function ChatInputBar({
  onSend,
  disabled,
  placeholder,
  draftSeed,
  draftSeedKey,
  streaming,
  onStop,
  composerRef,
  attachHref,
  note,
  onDraft,
  maxLength,
  describedBy,
}: ChatInputBarProps) {
  const [text, setText] = useState<string>(draftSeed ?? "");
  const barRef = useRef<HTMLDivElement>(null);
  const ownInputRef = useRef<HTMLTextAreaElement>(null);
  const inputRef = composerRef ?? ownInputRef;
  // The composer is disabled while a reply streams, and a disabled control
  // loses keyboard focus to the page. A message sent from the composer (its
  // textarea or Send) puts focus back in the textarea when the reply ends —
  // unless something else (a posed check, a dialog) has taken focus by then.
  const refocus = useRef(false);

  // Apply the seed when the parent bumps the key (e.g. after a mode switch) —
  // never on mount: useState already starts from it, and a mount-time reset
  // would erase text typed before this effect ran.
  const seededKey = useRef(draftSeedKey);
  useEffect(() => {
    if (draftSeedKey === undefined || draftSeedKey === seededKey.current) return;
    seededKey.current = draftSeedKey;
    setText(draftSeed ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftSeedKey]);

  useLayoutEffect(() => {
    if (disabled || !refocus.current) return;
    refocus.current = false;
    const active = document.activeElement;
    if (!active || active === document.body) inputRef.current?.focus();
  }, [disabled, inputRef]);

  const submit = () => {
    const trimmed = text.trim();
    if (!trimmed || disabled) return;
    refocus.current = !!barRef.current?.contains(document.activeElement);
    onSend(trimmed);
    setText("");
    onDraft?.("");
  };

  return (
    <div ref={barRef} className="relative flex shrink-0 flex-col gap-2.5 border-t border-t-border bg-bg-panel px-[var(--tutor-gutter,var(--sp-16))] pt-3.5 pb-7">
      {note && <span className="text-sm text-text-muted" data-testid="tutor-composer-note">{note}</span>}
      <div className="flex items-end gap-2.5 rounded-lg border border-border bg-bg-subtle px-3.5 py-2.5 transition-colors focus-within:border-accent">
        <textarea
          ref={inputRef}
          data-testid="tutor-input"
          maxLength={maxLength}
          aria-label="Message"
          aria-describedby={describedBy}
          value={text}
          onChange={(e) => { setText(e.target.value); onDraft?.(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          disabled={disabled}
          placeholder={placeholder}
          className="max-h-40 min-h-9 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 font-sans text-base leading-normal text-text outline-none"
          rows={1}
        />
        {streaming && onStop && (
          <button data-testid="tutor-stop" type="button" className="btn btn--sm" onClick={onStop} aria-label="Stop response">
            Stop
          </button>
        )}
        {attachHref && (
          // Material is added in the Library, where an upload is classified
          // and indexed for the tutor.
          <Link href={attachHref} data-testid="tutor-attach" aria-label="Attach material" title="Attach material" className="btn btn--ghost btn--sm">
            <Icon name="plus" size={15} />
          </Link>
        )}
        <button data-testid="tutor-send" type="button" className="btn btn--primary btn--sm" onClick={submit} disabled={disabled || !text.trim()} aria-label="Send">
          <Icon name="send" size={14} />
        </button>
      </div>
    </div>
  );
});

/** The loop tutor's turn carries a "Key idea:" paragraph the server adds
 *  (routes/learn_loop.py) — first in a teaching turn, after "The answer: …" in
 *  feedback. It shows as the design's key-idea block (a label over the idea)
 *  where it stands; the text still reads "Key idea: …" to a screen reader and
 *  to `textContent`. */
const KEY_IDEA = /^Key idea:\s*/;

export type TurnPart = { kind: "text"; text: string } | { kind: "key"; text: string };

export function splitKeyIdea(content: string): TurnPart[] {
  const parts: TurnPart[] = [];
  let buffer: string[] = [];
  const flush = () => {
    if (buffer.length) parts.push({ kind: "text", text: buffer.join("\n\n") });
    buffer = [];
  };
  for (const para of content.split("\n\n")) {
    const idea = KEY_IDEA.test(para) ? para.replace(KEY_IDEA, "").trim() : "";
    if (idea) {
      flush();
      parts.push({ kind: "key", text: idea });
    } else {
      buffer.push(para);
    }
  }
  flush();
  return parts;
}

function AssistantBody({ content, profile }: { content: string; profile: MarkdownProfile }) {
  const parts = splitKeyIdea(content);
  if (!parts.some((p) => p.kind === "key")) return <MarkdownChat profile={profile}>{content}</MarkdownChat>;
  return (
    <>
      {parts.map((p, i) => p.kind === "key" ? (
        <div key={i} data-testid="tutor-key-idea" className="mb-2.5 flex flex-col gap-1 rounded-md border border-sap-200 bg-sap-50 px-3.5 py-3">
          <span className="label-micro block text-sap-900">
            Key idea<span className="sr-only">: </span>
          </span>
          <MarkdownChat profile={profile}>{p.text}</MarkdownChat>
        </div>
      ) : (
        <MarkdownChat key={i} profile={profile}>{p.text}</MarkdownChat>
      ))}
    </>
  );
}

/** The tutor's mark (Chat.dc.html `.x-avatar`): Sapling's clover on the accent wash. */
function TutorAvatar() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent" aria-hidden>
      <Icon name="brain" size={16} />
    </span>
  );
}

/** A tutor bubble (Chat.dc.html `.x-bubble`). */
const BUBBLE = "box-border max-w-full self-start rounded-lg border border-border bg-bg-panel px-4 py-3 font-sans text-base leading-[1.6] text-text [overflow-wrap:anywhere]";

/**
 * A tutor turn (Chat.dc.html `.x-trow`): the avatar (on the first of a run of
 * turns, else its column kept empty) and the turn's column — its bubble, then
 * whatever sits under it. Also drawn outside the log (`TutorTurn`).
 */
export function TutorRow({ avatar = true, children, testId, hidden = false }: { avatar?: boolean; children: React.ReactNode; testId?: string; hidden?: boolean }) {
  return (
    <div className={cn("fade-in flex min-w-0 max-w-[85%] gap-3 self-start", hidden && "sr-only")} data-testid={testId} data-visually-hidden={hidden ? "true" : undefined}>
      <span className="w-8 shrink-0">{avatar && <TutorAvatar />}</span>
      <div className="flex min-w-0 flex-col gap-2">{children}</div>
    </div>
  );
}

/** One tutor turn outside the log, in a bubble. `plain` keeps a plain-text
 *  turn's own line breaks; a markdown turn lays out its own. */
export function PageTurn({ children, testId, plain = false }: { children: React.ReactNode; testId?: string; plain?: boolean }) {
  return (
    <TutorRow>
      <div className={cn(BUBBLE, plain && "whitespace-pre-wrap")} data-testid={testId}>{children}</div>
    </TutorRow>
  );
}

/** The typing row's content (Chat.dc.html `.x-typing`): three dots and what the tutor is doing. */
function Typing({ label }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 text-md text-text-muted">
      <i className={styles.dot} /><i className={styles.dot} /><i className={styles.dot} />&nbsp;{label || "Thinking…"}
    </span>
  );
}

const Message = React.memo(function Message({
  m,
  avatar = true,
  onRetry,
  markdown = "rich",
}: {
  m: ChatMsg;
  /** The first of a run of tutor turns carries the avatar. */
  avatar?: boolean;
  onRetry?: (m: ChatMsg) => void;
  /** The markdown a tutor turn may use (ChatPanel's `markdown`). */
  markdown?: MarkdownProfile;
}) {
  const isUser = m.role === "user";
  if (m.crisisSupport && !isUser) {
    // Sapling speaking, not the tutor: no tutor avatar, no bubble.
    return (
      <div className="fade-in w-full max-w-160 self-stretch">
        <CrisisSupportCard support={m.crisisSupport} />
      </div>
    );
  }
  if (isUser) {
    return (
      <div data-role="user" data-visually-hidden={m.visuallyHidden ? "true" : undefined}
        className={cn(!m.still && "chat-sent", "box-border max-w-[70%] self-end whitespace-pre-wrap rounded-lg bg-accent px-4 py-3 font-sans text-base leading-[1.6] text-accent-fg [overflow-wrap:anywhere]", m.visuallyHidden && "sr-only")}>
        {m.content}
      </div>
    );
  }
  return (
    <TutorRow avatar={avatar} testId="tutor-turn" hidden={m.visuallyHidden}>
      {(m.loading || m.content || m.interrupted) && (
        <div className={BUBBLE}>
          {m.loading ? <Typing label={m.loadingLabel} /> : (
            // ADR 0020: an interrupted turn keeps its partial text visible,
            // just dimmed — never blanked.
            <div className={cn(m.interrupted && "opacity-70")}>
              {m.content ? <AssistantBody content={m.content} profile={markdown} /> : null}
            </div>
          )}
          {m.interrupted && (
            <div data-testid="tutor-interrupted" className={cn("flex items-center gap-2.5 text-sm text-text-muted", m.content && "mt-2")}>
              <span className="italic">Interrupted</span>
              {onRetry && m.retryText && (
                <button data-testid="tutor-retry" type="button" className="btn btn--sm" onClick={() => onRetry(m)} aria-label="Retry this turn">
                  Retry
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {m.materialsGrounded && !m.interrupted && (
        <span data-testid="loop-materials-grounded" role="status" title={MATERIALS_GROUNDED_HINT}
          aria-label={`${MATERIALS_GROUNDED_LABEL}. ${MATERIALS_GROUNDED_HINT}`} className="text-sm text-text-muted">
          {MATERIALS_GROUNDED_LABEL}
        </span>
      )}
    </TutorRow>
  );
});
