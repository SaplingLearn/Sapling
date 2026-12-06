"use client";
// A chat's own pieces (board 11, and board 6's lines): the top bar's ⋯ menu
// (Rename, Delete), the end of its log (its own artifacts as cards, and the
// quiet line that points to today's plan), the line a graded quick check
// leaves under its verdict ("Counts toward Linked lists."), and what the
// composer carries while a written check is open.
import React, { useRef, useState } from "react";
import Dialog from "@/components/Dialog";
import { Icon } from "@/components/Icon";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/Menu";
import { ChatIndent, type ComposerAnswer } from "@/components/chat/ChatPanel";
import { COMPOSER_TEXT_ACTION } from "@/components/chat/ComposerFrames";
import type { LoopCheckItem } from "@/lib/api";
import { SESSION_NAME_MAX } from "@/lib/inputLimits";
import { ArtifactCard } from "../chat/artifacts/ArtifactCard";
import type { Artifact } from "../chat/artifacts/model";
import type { SessionKind } from "./sessions";

/** The ⋯ menu of a chat's top bar: Rename (a field in a dialog) and Delete (asked once more). */
export function ChatMenu({ title, onRename, onDelete }: {
  title: string;
  onRename: (title: string) => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState<"rename" | "delete" | null>(null);
  const [draft, setDraft] = useState(title);
  const field = useRef<HTMLInputElement>(null);
  const close = () => setOpen(null);
  const save = () => {
    const next = draft.trim();
    close();
    if (next && next !== title) onRename(next);
  };
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <button type="button" data-testid="tutor-chat-menu" aria-label="Chat options"
            className="inline-grid size-8 shrink-0 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-dim transition-colors hover:bg-bg-soft hover:text-text">
            <Icon name="more" size={16} />
          </button>
        </MenuTrigger>
        <MenuContent label="Chat options" align="end">
          <MenuItem data-testid="tutor-chat-rename" onSelect={() => { setDraft(title); setOpen("rename"); }}>Rename</MenuItem>
          <MenuItem data-testid="tutor-chat-delete" onSelect={() => setOpen("delete")}>Delete</MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={open === "rename"} onClose={close} title="Rename chat" size="sm" initialFocusRef={field}>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <input ref={field} aria-label="Chat name" data-testid="tutor-chat-name" className="field" value={draft} maxLength={SESSION_NAME_MAX}
            onChange={(e) => setDraft(e.target.value)} />
          <div className="flex justify-end gap-2">
            <button type="button" data-testid="tutor-chat-rename-cancel" className="btn btn--sm" onClick={close}>Cancel</button>
            <button type="submit" className="btn btn--sm btn--primary" data-testid="tutor-chat-rename-save" disabled={!draft.trim()}>Save</button>
          </div>
        </form>
      </Dialog>
      <Dialog open={open === "delete"} onClose={close} title="Delete this chat?" size="sm">
        <p className="m-0 mb-4 text-md text-text-dim">“{title}” and its messages are deleted. This can’t be undone.</p>
        <div className="flex justify-end gap-2">
          <button type="button" data-testid="tutor-chat-delete-cancel" className="btn btn--sm" onClick={close}>Cancel</button>
          <button type="button" className="btn btn--sm btn--primary" data-testid="tutor-chat-delete-confirm"
            onClick={() => { close(); onDelete(); }}>Delete</button>
        </div>
      </Dialog>
    </>
  );
}

/** Board 6: "Linked lists is on today's plan. Practice it there ›". */
export function ChatPlanLine({ concept, disabled, onPractice }: { concept: string; disabled: boolean; onPractice: () => void }) {
  return (
    <p data-testid="tutor-chat-plan-line" className="m-0 flex flex-wrap items-center justify-center gap-x-2.5 text-md text-text-dim">
      <span>{concept} is on today’s plan.</span>
      <button type="button" data-testid="tutor-chat-practice" onClick={onPractice} disabled={disabled}
        className="inline-flex cursor-pointer items-center gap-0.5 border-0 bg-transparent p-0 font-sans text-md font-semibold text-accent enabled:hover:underline disabled:cursor-default disabled:text-ink-400">
        Practice it there <Icon name="chev" size={12} />
      </button>
    </p>
  );
}

/** Under a quick check's verdict (one of its quiet lines), what it moved. */
export function CountsToward({ concept }: { concept: string | null }) {
  return (
    <p data-testid="tutor-quick-check-counts" className="m-0">
      Counts toward {concept || "this concept"}. A chat check moves your skill like any other.
    </p>
  );
}

/** The end of a chat's log (board 6): its own artifacts, each opening beside
 *  it, then — when the concept it is about is in today's plan — the line to it. */
export function ChatTail({ artifacts, sessionId, openId, onOpen, concept, onPractice, practiceDisabled }: {
  artifacts: readonly Artifact[];
  sessionId: string | null;
  /** The artifact open beside the chat, if any. */
  openId: string | null;
  onOpen: (id: string) => void;
  /** The concept on today's plan (null: no line). */
  concept: string | null;
  onPractice: () => void;
  practiceDisabled: boolean;
}) {
  const own = artifacts.filter((a) => !!sessionId && "sessionId" in a && a.sessionId === sessionId);
  return (
    <>
      {own.map((a) => (
        <ChatIndent key={a.id}><ArtifactCard a={a} beside open={openId === a.id} onOpen={() => onOpen(a.id)} /></ChatIndent>
      ))}
      {concept && <ChatPlanLine concept={concept} disabled={practiceDisabled} onPractice={onPractice} />}
    </>
  );
}

/** What the composer carries while a written check is open: its Hint, and a
 *  chat's Skip (a plan's check is not skipped), as bare text actions in its
 *  foot. None for a multiple-choice check (answered on its turn) or a
 *  plan-less session's (its turn keeps its own row). */
export function answerBoxOf(kind: SessionKind, item: LoopCheckItem | null, { hint, skip }: {
  hint: React.ReactNode; skip: { disabled: boolean; onSkip: () => void };
}): ComposerAnswer | undefined {
  if (!item || item.format === "mc_reason" || kind === "session") return undefined;
  if (kind === "plan") return { label: "Your answer", graded: true, hint };
  return {
    label: "Your answer", graded: false, hint,
    skip: <button type="button" data-testid="loop-check-skip" className={COMPOSER_TEXT_ACTION} disabled={skip.disabled} onClick={skip.onSkip}>Skip</button>,
  };
}
export { useChatArtifacts } from "./useChatArtifacts";
export { paneIdOf, useTurnActivity } from "./useTurnActivity";
export { ChatExam, examFor, examGreeting, inChatContextOf, useAnyRunOpen, useComposerClaim } from "./inChat";
