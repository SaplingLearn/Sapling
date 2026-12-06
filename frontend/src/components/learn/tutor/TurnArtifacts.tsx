"use client";
// What a turn that asked for an artifact shows in the conversation
// (docs/design/tutor-artifacts-in-chat.md; placed by useChatArtifacts): the
// "Making a cheat sheet…" placeholder while it is made, its "Open beside"
// card under the reply (the chat's artifact card, board 6), and a "which
// one?" reply's choices as chips.
import React from "react";
import { ChatIndent } from "@/components/chat/ChatPanel";
import type { LoopArtifactMaking } from "@/lib/api";
import { ArtifactCard } from "../chat/artifacts/ArtifactCard";
import type { Artifact } from "../chat/artifacts/model";
import { makingCopy } from "./chatArtifacts";

import { Button } from "@/components/ui";

/** While it is made: a quiet card in the shape of the one that replaces it. */
export function ArtifactMaking({ making }: { making: LoopArtifactMaking }) {
  const { label } = making;
  return (
    <ChatIndent>
      <div role="status" data-testid="artifact-making" data-kind={making.kind}
        className="card flex w-100 max-w-full items-center gap-3.5 rounded-lg border-dashed p-2 pr-3.5 font-sans">
        <span aria-hidden="true" className="h-20 w-30 flex-none animate-pulse rounded-md bg-bg-soft" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-sm text-text-muted">{label}</span>
          <span className="text-base font-semibold text-text-dim">{makingCopy(label)}</span>
        </span>
      </div>
    </ChatIndent>
  );
}

/** The cards of what a turn made, each opening beside the chat. */
export function TurnArtifactCards({ artifacts, openId, onOpen }: {
  artifacts: readonly Artifact[]; openId: string | null; onOpen: (id: string) => void;
}) {
  return (
    <>
      {artifacts.map((a) => (
        <ChatIndent key={a.id}><ArtifactCard a={a} beside open={openId === a.id} onOpen={() => onOpen(a.id)} /></ChatIndent>
      ))}
    </>
  );
}

/** "Which one?": a chip per choice; a pick is sent as the student's message. */
export function ArtifactAsk({ choices, disabled, onPick }: {
  choices: readonly { kind: string; label: string }[]; disabled: boolean; onPick: (label: string) => void;
}) {
  return (
    <ChatIndent>
      <div role="group" aria-label="What to make" data-testid="artifact-ask" className="flex flex-wrap items-center gap-2">
        {choices.map((c) => (
          <Button key={c.kind} size="sm" disabled={disabled} data-testid={`artifact-ask-${c.kind}`}
            onClick={() => onPick(c.label)}>{c.label}</Button>
        ))}
      </div>
    </ChatIndent>
  );
}
