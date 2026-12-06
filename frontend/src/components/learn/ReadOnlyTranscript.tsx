"use client";
// A wrapped-up (or legacy) session, read-only (wireframe T14): its
// conversation drawn by the same log as a live one (ChatPanel: the tutor's
// turns as markdown, inert as the loop draws them), and where the composer
// would be, a bar that says it is read-only with its one action: "Start a new
// session", or a plan's "Back to session n" (the plan sidebar's finished rows).
import { LEARNING_COPY } from "@/lib/learningCopy";
import React from "react";
import { ChatPanel, type ChatMsg } from "../chat/ChatPanel";

import { Button } from "@/components/ui";

const NOTHING = () => {};

export function ReadOnlyTranscript({ topic, messages, startDisabled, onStart, lede, startLabel }: {
  topic: string;
  messages: ChatMsg[];
  startDisabled: boolean;
  onStart: () => void;
  /** What the bar says it is (default: "“<topic>” — an earlier session …"). */
  lede?: string;
  /** The action's words (default: New session). */
  startLabel?: string;
}) {
  return (
    <div data-testid="loop-readonly-transcript" className="flex h-full min-h-0 flex-col">
      <ChatPanel messages={messages} onSend={NOTHING} markdown="inert"
        tail={messages.length === 0 ? <p className="m-0 text-md text-text-muted">No messages in this session.</p> : null}
        footer={(
          <>
            <span className="chip">Read-only</span>
            <span className="min-w-0 flex-1 text-base text-text-dim">
              {lede ?? `${topic ? `“${topic}” — ` : ""}an earlier session. Start a new one to keep learning.`}
            </span>
            <Button data-testid="loop-readonly-new-session" variant="primary" size="sm" disabled={startDisabled}
              onClick={onStart}>
              {startLabel ?? LEARNING_COPY.newSession}
            </Button>
          </>
        )} />
    </div>
  );
}
