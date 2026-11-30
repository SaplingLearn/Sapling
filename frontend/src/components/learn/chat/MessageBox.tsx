"use client";
// The chat-first Tutor's way in: one message box (the composer's beige box on
// the page, a little larger) and the suggestions under it as pills.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "../../Icon";

export function MessageBox({ placeholder, busy, onSend, chip, testId }: {
  placeholder: string;
  busy: boolean;
  onSend: (text: string) => void;
  /** A short label beside Send (the course's code). */
  chip?: string | null;
  testId?: string;
}) {
  const [text, setText] = useState("");
  const send = () => {
    const t = text.trim();
    if (!t || busy) return;
    onSend(t);
  };
  return (
    <div className="flex items-end gap-2.5 rounded-lg border border-border bg-bg-panel px-4 py-3.5 shadow-sm focus-within:border-accent" data-testid={testId}>
      <textarea
        aria-label="Message" rows={2} value={text} placeholder={placeholder} data-testid={testId ? `${testId}-input` : undefined}
        className="min-h-[52px] flex-1 resize-none border-0 bg-transparent py-1.5 font-sans text-lg leading-normal text-text outline-none"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
      />
      {chip && <span className="chip mb-1.5">{chip}</span>}
      <button type="button" aria-label="Start" className="btn btn--primary btn--sm" aria-disabled={busy || !text.trim()} onClick={send} data-testid={testId ? `${testId}-send` : undefined}>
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
    <div className={cn("flex flex-wrap gap-1.5", center && "justify-center")} data-testid="chat-suggestions">
      {items.map((s) => (
        <button key={s.id} type="button" disabled={disabled} onClick={s.go} data-testid={`chat-suggest-${s.id}`}
          className="rounded-full border border-border bg-bg-subtle px-3.5 py-1.5 font-sans text-sm font-medium text-text-dim transition-colors hover:border-accent-border hover:text-text disabled:opacity-50">
          {s.label}
        </button>
      ))}
    </div>
  );
}
