"use client";
// The session's conversation: every phase is one chat (Chat.dc.html). The log,
// the composer the open question's answer is typed into (once the session is
// wrapped up, the read-only bar in its place), and the cards each turn carries
// — all one ChatPanel, so a phase change never remounts it. While the session
// is on its way (`loading`, a switch), its skeleton stands where the log will
// be and the composer waits under it.
import React from "react";
import { ChatPanel, type ChatMsg, type ComposerAnswer } from "../chat/ChatPanel";
import type { AttachSource } from "../chat/AttachPicker";
import type { OpenableActivityItem } from "../chat/ActivityTrail";
import type { TutorActivityRow } from "@/lib/tutorActivity";
import type { ComposerSpec } from "@/lib/learn/composer";
import { anyOf } from "@/lib/learn/predicates";
import styles from "./LoopLearn.module.css";
import { ConversationSkeleton } from "./tutor/ConversationSkeleton";

const NO_MESSAGES: ChatMsg[] = [];

export function LoopConversation({ messages, composerRef, composer, onSend, onDraft, afterMessage, turnFoot,
  head, tail, streamingText, streamingActivity, onOpenActivity, onStop, onRetry, disabled, answer, attach,
  screenshotUser,
  draftSeed, draftSeedKey, footer, sessionKey, loading = false,
}: {
  messages: ChatMsg[];
  composerRef: React.RefObject<HTMLTextAreaElement | null>;
  composer: ComposerSpec;
  onSend: (text: string, files?: ChatMsg["attachments"], imageIds?: readonly string[]) => void;
  onDraft?: (text: string) => void;
  afterMessage: (m: ChatMsg) => React.ReactNode;
  turnFoot: React.ComponentProps<typeof ChatPanel>["turnFoot"];
  head: React.ReactNode;
  tail: React.ReactNode;
  streamingText: string | null;
  streamingActivity: TutorActivityRow[];
  onOpenActivity: (item: OpenableActivityItem) => void;
  onStop: () => void;
  onRetry: (m: ChatMsg) => void;
  /** A start or a scope read is still settling: the composer waits for it. */
  disabled: boolean;
  answer?: ComposerAnswer;
  attach?: AttachSource;
  /** Whose screenshots the composer takes and a sent message shows (ChatPanel). */
  screenshotUser?: string | null;
  draftSeed: string;
  draftSeedKey: number;
  /** A wrapped-up session: the read-only bar (ReadOnlyBar) stands where the composer was. */
  footer?: React.ReactNode;
  /** Which conversation is on screen (ChatPanel's `sessionKey`). */
  sessionKey: string;
  /** A switch is bringing this session: its messages are not here yet. The log
   *  is empty under the skeleton, so its history landing jumps to its end. */
  loading?: boolean;
}) {
  return (
    <div data-testid="loop-messages" data-conversation className={styles.fill}>
      <ChatPanel
        messages={loading ? NO_MESSAGES : messages}
        composerRef={composerRef}
        onSend={onSend}
        onDraft={onDraft}
        maxLength={composer.max}
        describedBy={composer.describedBy}
        afterMessage={afterMessage} turnFoot={turnFoot} head={loading ? <ConversationSkeleton /> : head}
        tail={loading ? null : tail}
        streamingText={loading ? null : streamingText} streamingActivity={streamingActivity} onOpenActivity={onOpenActivity}
        onStop={onStop}
        onRetry={onRetry}
        disabled={anyOf(disabled, loading, composer.off)}
        placeholder={composer.placeholder}
        answer={answer}
        attach={attach}
        screenshotUser={screenshotUser}
        // Z08: code serves class material verbatim here (a check pose, an H2
        // passage, a worked sibling, a reference): drawn inert, never a live link
        markdown="inert"
        draftSeed={draftSeed}
        draftSeedKey={draftSeedKey}
        footer={loading ? undefined : footer}
        sessionKey={sessionKey}
      />
    </div>
  );
}
