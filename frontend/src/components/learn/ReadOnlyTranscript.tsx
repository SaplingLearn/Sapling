"use client";
// A wrapped-up (or legacy) session, read-only (wireframe T14): its
// conversation drawn by the same log as a live one (ChatPanel: the tutor's
// turns as markdown, inert as the loop draws them), and where the composer
// would be, a bar that says it is read-only with its one action: "Start a new
// session", or a plan's "Back to session n" (the plan sidebar's finished rows).
// The same bar (`ReadOnlyBar`) stands under a session the moment it is wrapped
// up, so a wrap-up reads the same live and reopened.
// The artifacts the session made keep their cards (`cards`), under the replies
// they were made for, each opening beside it as in a live session.
import { LEARNING_COPY } from "@/lib/learningCopy";
import React from "react";
import { ChatPanel, type ChatMsg } from "../chat/ChatPanel";
import type { chatArtifactsView } from "./tutor/useChatArtifacts";

import { Button, Chip } from "@/components/ui";
const NOTHING = () => {};

export function ReadOnlyTranscript({ topic, messages, startDisabled, onStart, lede, startLabel, cards }: {
  topic: string;
  messages: ChatMsg[];
  /** The session's artifact cards: under their replies, and the ones placed under none. */
  cards?: Pick<ReturnType<typeof chatArtifactsView>, "after" | "looseCards">;
  startDisabled: boolean;
  onStart: () => void;
  /** What the bar says it is (default: "“<topic>” — an earlier session …"). */
  lede?: string;
  /** The action's words (default: New session). */
  startLabel?: string;
}) {
  return (
    <div data-testid="loop-readonly-transcript" className="flex h-full min-h-0 flex-col">
      <ChatPanel messages={messages} onSend={NOTHING} markdown="inert" afterMessage={cards?.after}
        tail={messages.length === 0 ? <p className="m-0 text-md text-text-muted">No messages in this session.</p> : cards?.looseCards}
        footer={<ReadOnlyBar startDisabled={startDisabled} onStart={onStart} startLabel={startLabel}
          lede={lede ?? `${topic ? `“${topic}” — ` : ""}an earlier session. Start a new one to keep learning.`} />} />
    </div>
  );
}

export type ReadOnlyBarProps = {
  /** What the bar says the session is. */
  lede: string;
  /** The action's words (default: New session). */
  startLabel?: string;
  startDisabled: boolean;
  onStart: () => void;
};

/** The bar where the composer would be once a session can only be read: a
 *  session reopened here, and the one just wrapped up (LoopConversation's
 *  `footer`). Read-only, what the session is, and its one way on. */
export function ReadOnlyBar({ lede, startLabel, startDisabled, onStart }: ReadOnlyBarProps) {
  return (
    <>
      <Chip>Read-only</Chip>
      <span data-testid="loop-readonly-lede" className="min-w-0 flex-1 text-base text-text-dim">{lede}</span>
      <Button data-testid="loop-readonly-new-session" variant="primary" size="sm" disabled={startDisabled} onClick={onStart}>
        {startLabel ?? LEARNING_COPY.newSession}
      </Button>
    </>
  );
}
