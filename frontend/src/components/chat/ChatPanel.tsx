"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { CHAT_MESSAGE_MAX } from "@/lib/inputLimits";
import { CrisisSupportCard } from "../safety/CrisisSupportCard";
import type { CrisisSupport } from "@/lib/crisisSupport";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import type { MarkdownProfile } from "./inertMarkdown";
import { MATERIALS_GROUNDED_HINT, MATERIALS_GROUNDED_LABEL } from "@/lib/loopTrustChrome";
import styles from "./ChatPanel.module.css";
import { COMPOSER_FIELD, ComposerCard, ROUND_QUIET, RoundSend, RoundStop, useAutoGrow, type ComposerAnswer } from "./ComposerFrames";
import { ActivityTrail, ThinkingRow, type OpenableActivityItem } from "./ActivityTrail";
import { useFollowBottom } from "./followBottom";
import { useStreamKeys } from "./streamKeys";
import { AttachButton, AttachedChips, SentFiles, useAttached, type AttachedFile, type AttachSource } from "./AttachPicker";
import {
  ScreenshotButton, ScreenshotThumbs, SentScreenshots, imageFilesOf, useScreenshots, type SentShot,
} from "./Screenshots";
import type { TutorActivityRow } from "@/lib/tutorActivity";

export type { ComposerAnswer } from "./ComposerFrames";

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
  /** The tutor's activity trail of this turn (lib/tutorActivity.ts): quiet
   *  rows above its text, as it streams and after, and after a reload. */
  activity?: readonly TutorActivityRow[];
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
  /** The Library files the student's message carried (chat/AttachPicker.tsx). */
  attachments?: readonly AttachedFile[];
  /** The screenshots it carried (chat/Screenshots.tsx). */
  screenshots?: readonly SentShot[];
}

interface ChatPanelProps {
  messages: ChatMsg[];
  /** A message, the Library files picked for it with "+", and the ids of the
   *  screenshots pasted, dropped or picked for it (chat/Screenshots.tsx). */
  onSend: (text: string, files: readonly AttachedFile[], imageIds: readonly string[]) => void;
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
  /** The streaming turn's activity trail so far (its rows above the text). */
  streamingActivity?: readonly TutorActivityRow[];
  /** A document or an artifact a trail row lists, opened beside the chat. */
  onOpenActivity?: (item: OpenableActivityItem) => void;
  /** Abort the in-flight turn. Shown only while streaming. */
  onStop?: () => void;
  /** Re-dispatch an interrupted turn (ADR 0020). Receives the interrupted
   *  message; Learn re-sends its `retryText` after dropping the failed pair. */
  onRetry?: (m: ChatMsg) => void;
  /** The composer's textarea, for a parent that moves keyboard focus to it. */
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  /** Content the log carries after a message (an answered check under the
   *  turn that posed it). */
  afterMessage?: (m: ChatMsg) => React.ReactNode;
  /** Quiet lines a tutor turn carries under its text, inside the turn (a
   *  graded answer's verdict under the feedback that answers it). */
  turnFoot?: (m: ChatMsg) => React.ReactNode;
  /** The start of the log, before the first message (what was said before any). */
  head?: React.ReactNode;
  /** The end of the log: the open card and the action rows under the latest turn. */
  tail?: React.ReactNode;
  /** The composer's "+": the Library files a message can carry (chat/AttachPicker.tsx). */
  attach?: AttachSource;
  /** Whose screenshots these are. Set, the composer takes a pasted, dropped or
   *  picked image and a sent message shows the ones it carried; unset, there
   *  are no screenshots on this surface at all (chat/Screenshots.tsx). */
  screenshotUser?: string | null;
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
  /** The composer answers an open written check: its Hint (and Skip) in the foot. */
  answer?: ComposerAnswer;
  /** A conversation that can only be read (a finished session): this bar
   *  stands where the composer would. */
  footer?: React.ReactNode;
  /** Which conversation this is (the session on screen): a change jumps to its
   *  end and starts its streams' keys afresh. Omitted: the mount is the conversation. */
  sessionKey?: string;
}

export function ChatPanel({
  messages,
  onSend,
  disabled,
  placeholder = "Ask or respond…",
  draftSeed,
  draftSeedKey,
  streamingText,
  streamingActivity,
  onOpenActivity,
  onStop,
  onRetry,
  composerRef,
  afterMessage,
  turnFoot,
  head,
  tail,
  attach,
  screenshotUser,
  note,
  onDraft,
  maxLength = CHAT_MESSAGE_MAX,
  describedBy,
  markdown = "rich",
  answer,
  footer,
  sessionKey = "",
}: ChatPanelProps) {
  const isStreaming = streamingText !== null && streamingText !== undefined;

  const { scroll: logRef, content: contentRef, cushion: cushionRef, onScroll, ease, jump, hold } = useFollowBottom();

  // A session opening, or its history landing in an empty log, jumps to its end;
  // the conversation growing eases there (followBottom.ts). Sending a message
  // holds onto the end again.
  const count = messages.length;
  const last = messages[count - 1];
  const lastId = last?.id;
  const sentLast = last?.role === "user";
  const seen = useRef<{ session: string; count: number; lastId?: string } | null>(null);
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { session: sessionKey, count, lastId };
    if (!was || was.session !== sessionKey || (was.count === 0 && count > 0)) {
      jump();
      return;
    }
    if (lastId !== was.lastId && sentLast) hold();
    ease();
  }, [sessionKey, count, lastId, sentLast, streamingText, jump, hold, ease]);

  // One list: the streaming row is the last of the rows, wrapped as they are,
  // so the saved turn that replaces it keeps its node (streamKeys.ts).
  const { streamKey, keyOf } = useStreamKeys(messages, isStreaming, sessionKey);
  const row = (key: string, msg: ChatMsg, extra?: { foot?: React.ReactNode; after?: React.ReactNode }) => (
    <React.Fragment key={key}>
      <Message m={msg} onRetry={onRetry} markdown={markdown} onOpenActivity={onOpenActivity} foot={extra?.foot}
        screenshotUser={screenshotUser} />
      {extra?.after}
    </React.Fragment>
  );
  const rows = messages.map((msg) => row(keyOf(msg), msg, { foot: msg.role === "assistant" ? turnFoot?.(msg) : undefined, after: afterMessage?.(msg) }));
  // Message exactly as a settled turn, so a streaming reply never styles
  // differently from a finished one. The log already declares role="log"
  // aria-live="polite": its appearance is announced without a nested live region.
  if (streamKey !== null) {
    rows.push(row(streamKey, { id: "streaming", role: "assistant", content: streamingText ?? "", loading: streamingText === "", activity: streamingActivity }));
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Focusable (tabIndex 0): the log scrolls on its own, and a scrolling
          region must be reachable from the keyboard (WCAG 2.1.1) — the arrow
          keys then scroll the history. */}
      <div
        ref={logRef}
        onScroll={onScroll}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-atomic="false"
        aria-label="Conversation"
        data-testid="tutor-messages"
        tabIndex={0}
        className={cn("flex min-h-0 flex-1 flex-col overflow-y-auto outline-none", CHAT_COLUMN)}
      >
        <div ref={contentRef} className="flex flex-col gap-4 py-8">
        {head}
        {rows}
        {tail && <div data-testid="chat-footer" className="flex flex-col gap-4">{tail}</div>}
        </div>
        {/* Takes the height the content just lost and glides it away (followBottom.ts). */}
        <div ref={cushionRef} aria-hidden="true" className="shrink-0" />
      </div>
      {footer ? (
        <div data-testid="tutor-readonly-footer" className={cn("flex shrink-0 flex-wrap items-center gap-3 border-t border-t-border bg-bg-panel py-3.5", CHAT_COLUMN)}>{footer}</div>
      ) : <ChatInputBar
        onSend={onSend}
        disabled={disabled || isStreaming}
        placeholder={placeholder}
        draftSeed={draftSeed}
        draftSeedKey={draftSeedKey}
        streaming={isStreaming}
        onStop={onStop}
        composerRef={composerRef}
        attach={attach}
        screenshotUser={screenshotUser}
        note={note}
        onDraft={onDraft}
        maxLength={maxLength}
        describedBy={describedBy}
        answer={answer}
      />}
    </div>
  );
}

/** A card or an action row under a tutor turn, lined up with its text
 *  (past the tutor's mark: TUTOR_ROW's inset). */
export function ChatIndent({ children }: { children: React.ReactNode }) {
  return <div className="box-border max-w-[85%] pl-11">{children}</div>;
}

interface ChatInputBarProps {
  onSend: (text: string, files: readonly AttachedFile[], imageIds: readonly string[]) => void;
  disabled?: boolean;
  placeholder: string;
  draftSeed?: string;
  draftSeedKey?: number;
  streaming?: boolean;
  onStop?: () => void;
  composerRef?: React.RefObject<HTMLTextAreaElement | null>;
  attach?: AttachSource;
  note?: string | null;
  onDraft?: (text: string) => void;
  maxLength: number;
  describedBy?: string;
  answer?: ComposerAnswer;
  screenshotUser?: string | null;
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
  attach,
  screenshotUser,
  note,
  onDraft,
  maxLength,
  describedBy,
  answer,
}: ChatInputBarProps) {
  const [text, setText] = useState<string>(draftSeed ?? "");
  const attached = useAttached();
  // An open written check is answered, not chatted at: no screenshots on it.
  const shots = useScreenshots(answer ? "" : (screenshotUser ?? ""));
  const takesShots = !!screenshotUser && !answer;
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
    // A screenshot still uploading has no id yet, so sending now would send
    // the message without it. Send simply waits (it is disabled below).
    if (!trimmed || disabled || shots.uploading) return;
    refocus.current = !!barRef.current?.contains(document.activeElement);
    onSend(trimmed, attached.picked, shots.ids);
    attached.clear();
    shots.clear();
    setText("");
    onDraft?.("");
  };

  useAutoGrow(inputRef, text);
  const ready = !disabled && !!text.trim() && !shots.uploading;

  const field = (
    <textarea
      ref={inputRef}
      data-testid="tutor-input"
      maxLength={maxLength}
      aria-label={answer ? answer.label : "Message"}
      aria-describedby={describedBy}
      value={text}
      onChange={(e) => { setText(e.target.value); onDraft?.(e.target.value); }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
          e.preventDefault();
          submit();
        }
      }}
      onPaste={takesShots ? (e) => {
        // How a screenshot usually arrives. Only an image is taken — pasted
        // text keeps falling through to the field untouched.
        const files = imageFilesOf(e.clipboardData);
        if (!files.length) return;
        e.preventDefault();
        shots.add(files);
      } : undefined}
      disabled={disabled}
      placeholder={placeholder}
      className={COMPOSER_FIELD}
      rows={1}
    />
  );
  // Stopping a reply that is still arriving: Send turns into Stop.
  const stop = streaming && onStop ? <RoundStop onStop={onStop} /> : null;
  // "+": Library files picked for this message, shown as chips above the field
  const plus = attach && <AttachButton source={attach} picked={attached.picked} onToggle={attached.toggle} className={ROUND_QUIET} />;
  // The camera beside it: the third way to attach a screenshot, for anyone not
  // pasting or dropping one (chat/Screenshots.tsx).
  const camera = takesShots && (
    <ScreenshotButton onPick={shots.add} disabled={disabled || shots.full} className={ROUND_QUIET} />
  );

  return (
    // The card floats on the page at the foot of the conversation; the log
    // fades out under its top edge. The column's side padding stays on this
    // element (e2e/tutor-layout.spec.ts lines it up with the log's).
    <div ref={barRef} data-testid="tutor-composer" className={cn("relative flex shrink-0 flex-col gap-2 pt-1 pb-5", CHAT_COLUMN)}
      onDragOver={takesShots ? (e) => { if (imageFilesOf(e.dataTransfer).length) e.preventDefault(); } : undefined}
      onDrop={takesShots ? (e) => {
        const files = imageFilesOf(e.dataTransfer);
        if (!files.length) return;
        e.preventDefault();
        shots.add(files);
      } : undefined}>
      <span aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-full h-6", styles.fade)} />
      {note && <span className="px-1 text-sm text-text-muted" data-testid="tutor-composer-note">{note}</span>}
      {/* An open written check: the same card, its Hint (and Skip) where "+" sits. */}
      <ComposerCard testId={answer ? "loop-answer-box" : undefined} graded={answer?.graded} field={field}
        left={answer ? <>{answer.hint}{answer.skip}</> : <>{plus}{camera}</>}
        head={answer ? undefined : (
          <><AttachedChips files={attached.picked} onRemove={attached.remove} />
            <ScreenshotThumbs shots={shots.shots} onRemove={shots.remove} /></>
        )}
        right={stop ?? <RoundSend testId="tutor-send" ready={ready} onClick={submit} disabled={!ready} />} />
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

/** The conversation's side padding: a third of the room beyond a 46rem
 *  column on each side (owner: 2026-12-05 a centred 46rem was too narrow and
 *  half of it too wide; 2026-12-06 narrower again), so the log, the composer
 *  and the read-only footer stay centred; never less than the Tutor's gutter.
 *  The log still scrolls at the window's edge. */
export const CHAT_COLUMN = "px-[max(var(--tutor-gutter,var(--sp-16)),calc((100%_-_--spacing(184))/3))]";

/** A tutor turn's text: plain on the page, no box (owner, 2026-12-05), with
 *  the tutor's clover beside it (TutorMark; owner, 2026-12-08). The
 *  student's own message keeps its accent bubble on the right. */
export const BUBBLE = "box-border max-w-full self-start font-sans text-base leading-[1.6] text-text [overflow-wrap:anywhere]";

/**
 * A tutor turn: its text, then whatever sits under it. Also drawn outside the
 * log (`PageTurn`).
 */
/** The student's message: on the right, at most 70% of the column (a chat quiz's typed answer wears it too). */
export const USER_BUBBLE = "box-border max-w-[70%] self-end whitespace-pre-wrap rounded-lg bg-accent px-4 py-3 font-sans text-base leading-[1.6] text-accent-fg [overflow-wrap:anywhere]";

/** A tutor turn's place in the log: on the left, at most 85% of the column,
 *  its content set in past the tutor's mark (TutorMark stands in the inset). */
const TUTOR_ROW_BASE = "fade-in box-border flex min-w-0 max-w-[85%] flex-col gap-2 self-start pl-11";
export const TUTOR_ROW = cn(TUTOR_ROW_BASE, "relative");

/** The tutor's mark beside a turn: the Tutor's clover (its nav icon) on the
 *  accent's soft ground, level with the turn's first line. Needs a
 *  `relative` row (TUTOR_ROW). */
export function TutorMark() {
  return (
    <span aria-hidden data-testid="tutor-mark" className="absolute -top-1 left-0 grid size-8 place-items-center rounded-full bg-accent-soft text-accent">
      <Icon name="clover" size={16} />
    </span>
  );
}

export function TutorRow({ children, testId, hidden = false }: { children: React.ReactNode; testId?: string; hidden?: boolean }) {
  return (
    <div className={hidden ? cn(TUTOR_ROW_BASE, "sr-only") : TUTOR_ROW} data-testid={testId} data-visually-hidden={hidden ? "true" : undefined}>
      <TutorMark />
      {children}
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

const Message = React.memo(function Message({
  m,
  onRetry,
  markdown = "rich",
  onOpenActivity,
  foot,
  screenshotUser,
}: {
  m: ChatMsg;
  onRetry?: (m: ChatMsg) => void;
  /** The markdown a tutor turn may use (ChatPanel's `markdown`). */
  markdown?: MarkdownProfile;
  onOpenActivity?: (item: OpenableActivityItem) => void;
  /** Quiet lines under the turn's text (ChatPanel's `turnFoot`). */
  foot?: React.ReactNode;
  /** Whose screenshots a sent message's are (ChatPanel's `screenshotUser`). */
  screenshotUser?: string | null;
}) {
  const isUser = m.role === "user";
  if (m.crisisSupport && !isUser) {
    // Sapling speaking, not the tutor: a card of its own.
    return (
      <div className="fade-in w-full max-w-160 self-stretch">
        <CrisisSupportCard support={m.crisisSupport} />
      </div>
    );
  }
  if (isUser) {
    return (
      <>
        <div data-role="user" data-visually-hidden={m.visuallyHidden ? "true" : undefined}
          className={cn(!m.still && "chat-sent", USER_BUBBLE, m.visuallyHidden && "sr-only")}>
          {m.content}
        </div>
        <SentFiles files={m.attachments} hidden={m.visuallyHidden} />
        {screenshotUser && (
          <SentScreenshots userId={screenshotUser} shots={m.screenshots} hidden={m.visuallyHidden} />
        )}
      </>
    );
  }
  // A row still running carries its own moving mark: no "Thinking…" under it.
  const working = m.activity?.some((r) => r.status === "running");
  return (
    <TutorRow testId="tutor-turn" hidden={m.visuallyHidden}>
      {m.activity && <ActivityTrail rows={m.activity} onOpen={onOpenActivity} />}
      {m.loading && !working && <ThinkingRow />}
      {!m.loading && (m.content || m.interrupted) && (
        <div className={BUBBLE}>
          {/* ADR 0020: an interrupted turn keeps its partial text visible, just dimmed — never blanked. */}
          <div className={cn(m.interrupted && "opacity-70")}>
            {m.content ? <AssistantBody content={m.content} profile={markdown} /> : null}
          </div>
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
      {foot}
    </TutorRow>
  );
});
