"use client";
// The chat-first Tutor's way in (Chat.dc.html `.x-composerbox.x-homebox`): one
// message box on the page, and the suggestions under it as pills (`.x-pill`).
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "../../Icon";
import { dotColor } from "../tutor/sessions";

/** The course the box starts in, shown beside Send; a click moves to the next. */
export type BoxCourse = { code: string; color: string; onNext: (() => void) | null };

export function MessageBox({ placeholder, busy, onSend, course, testId }: {
  placeholder: string;
  busy: boolean;
  onSend: (text: string) => void;
  /** The course picker beside Send (New session's). */
  course?: BoxCourse | null;
  testId?: string;
}) {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
  };
  return (
    <div className="flex items-end gap-2.5 rounded-lg border border-border bg-bg-panel px-4 py-3.5 shadow-sm transition-colors focus-within:border-accent" data-testid={testId}>
      <textarea
        aria-label="Message" rows={2} value={text} placeholder={placeholder} data-testid={testId ? `${testId}-input` : undefined}
        className="max-h-40 min-h-13 flex-1 resize-none border-0 bg-transparent px-0 py-1.5 font-sans text-lg leading-normal text-text outline-none"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
      />
      {course && (
        <button type="button" className="btn btn--sm" title="Change course" data-testid={testId ? `${testId}-course` : undefined}
          disabled={!course.onNext} onClick={() => course.onNext?.()}>
          <span aria-hidden className="size-2.25 shrink-0 rounded-full bg-(--dot)" style={dotColor(course.color)} />
          {course.code}
        </button>
      )}
      <button type="button" aria-label="Send" className="btn btn--primary btn--sm" aria-disabled={busy || !text.trim()} onClick={send} data-testid={testId ? `${testId}-send` : undefined}>
        <Icon name="send" size={14} />
      </button>
    </div>
  );
}

export function Suggestions({ items, disabled, center = false }: {
  items: { id: string; label: string; go: () => void }[];
  disabled?: boolean;
  center?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", center && "justify-center")} data-testid="chat-suggestions">
      {items.map((s) => (
        <button key={s.id} type="button" disabled={disabled} onClick={s.go} data-testid={`chat-suggest-${s.id}`}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm leading-[1.3] font-medium text-text-dim transition-colors hover:border-accent-border hover:text-text disabled:opacity-50">
          {s.label}
        </button>
      ))}
    </div>
  );
}
