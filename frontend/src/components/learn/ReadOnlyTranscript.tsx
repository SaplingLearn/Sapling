"use client";
// A wrapped-up (or legacy) session, read-only (wireframe T14; moved out of
// LoopLearn.tsx unchanged): its transcript and "Start a new session".
import { LEARNING_COPY } from "@/lib/learningCopy";
import React from "react";
import { cn } from "@/lib/cn";
import { Button, Chip } from "@/components/ui";
import type { ChatMsg } from "../chat/ChatPanel";

// A bubble's widest is 85%, so the two sides stay visibly apart.
const TURN = "max-w-[85%]";
const BUBBLE = "rounded-md px-3 py-2 text-base whitespace-pre-wrap";

export function ReadOnlyTranscript({ topic, messages, startDisabled, onStart }: {
  topic: string;
  messages: ChatMsg[];
  startDisabled: boolean;
  onStart: () => void;
}) {
  return (
    <div className="flex-1 overflow-y-auto px-8 py-5">
      <div className="flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Chip>Read-only</Chip>
          <span className="text-base text-text-dim">
            {topic ? `“${topic}” — ` : ""}an earlier session. Start a new one to keep learning.
          </span>
          <div className="flex-1" />
          <Button data-testid="loop-readonly-new-session" variant="primary" size="sm" disabled={startDisabled}
            onClick={onStart}>
            {LEARNING_COPY.newSession}
          </Button>
        </div>
        <div
          data-testid="loop-readonly-transcript"
          className="card flex flex-col gap-3 p-(--pad-lg)"
        >
          {messages.length === 0 && (
            <div className="text-md text-text-muted">No messages in this session.</div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={cn(TURN, m.role === "user" ? "self-end" : "self-start")}>
              <div className="label-micro mb-0.5">{m.role === "user" ? "You" : "Tutor"}</div>
              <div className={cn(BUBBLE, m.role === "user" ? "bg-accent-soft" : "bg-bg-soft")}>{m.content}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
