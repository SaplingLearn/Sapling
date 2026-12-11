"use client";
// What a turn that asked for an artifact shows in the conversation
// (docs/design/tutor-artifacts-in-chat.md; placed by useChatArtifacts): the
// "Making a cheat sheet…" placeholder while it is made; under the reply, what
// it made: a practice set's quiz or a deck's cards taken right there, any
// other kind's "Open beside" card (the chat's artifact card, board 6); and a
// "which one?" reply's choices as chips.
import React from "react";
import { ChatIndent } from "@/components/chat/ChatPanel";
import type { ChatArtifactRow, LoopArtifactMaking } from "@/lib/api";
import { answeredInChat } from "@/lib/artifactKinds";
import { ArtifactCard } from "../chat/artifacts/ArtifactCard";
import type { Artifact } from "../chat/artifacts/model";
import { artifactIdOf } from "../chat/artifacts/useCourseArtifacts";
import { makingCopy } from "./chatArtifacts";
import { ChatCards, ChatPractice, madeCards } from "./inChat";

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

/** What the chat needs to take answers on what a turn made. */
export type InChatContext = {
  userId: string;
  /** The chat takes answers (a live session, not a transcript). */
  answerable: boolean;
  /** Where Quiz comes back to (this session). */
  back: string;
  /** Rows made on this screen: a practice set among them starts at once. */
  live: ReadonlySet<string>;
};

/** What a turn made, under its reply, one renderer per kind (the registry's
 *  `places`): a kind answered in the chat is taken right there (a practice
 *  set's quiz, a deck's new cards); every other kind is a card that opens it
 *  beside the chat. A row whose kind is answered in the chat but that has
 *  nothing to take there (a deck with no new cards) is its card. */
export function TurnArtifactCards({ rows, artifacts, openId, onOpen, inChat }: {
  rows: readonly ChatArtifactRow[]; artifacts: ReadonlyMap<string, Artifact>; openId: string | null; onOpen: (id: string) => void; inChat: InChatContext;
}) {
  const seen = new Set<string>();
  return (
    <>
      {rows.map((row) => {
        const id = artifactIdOf(row);
        const a = artifacts.get(id);
        if (row.kind === "practice" && answeredInChat(row.kind)) {
          return <ChatPractice key={row.id} row={row} userId={inChat.userId} live={inChat.live.has(row.id)} answerable={inChat.answerable} back={inChat.back} />;
        }
        const cards = row.kind === "flashcards" && answeredInChat(row.kind) ? madeCards(row, a) : [];
        if (cards.length > 0) return <ChatCards key={`${row.id}:${cards.map((c) => c.id).join(",")}`} row={row} initial={cards} onOpen={() => onOpen(id)} />;
        if (!a || seen.has(id)) return null;
        seen.add(id);
        return <ChatIndent key={row.id}><ArtifactCard a={a} beside open={openId === id} onOpen={() => onOpen(id)} /></ChatIndent>;
      })}
    </>
  );
}

/** Artifacts placed under no reply, each a card that opens it beside the chat. */
export function BesideCards({ artifacts, openId, onOpen }: { artifacts: readonly Artifact[]; openId: string | null; onOpen: (id: string) => void }) {
  if (artifacts.length === 0) return null;
  return <>{artifacts.map((a) => <ChatIndent key={a.id}><ArtifactCard a={a} beside open={openId === a.id} onOpen={() => onOpen(a.id)} /></ChatIndent>)}</>;
}


/** "Which one?": a chip per choice; a pick is sent as the student's message. */
/** Under a reply whose turn found the course's shelf full: open the
 *  artifacts list, where one is opened and deleted. */
export function ShelfFull({ onOpen }: { onOpen: () => void }) {
  return (
    <ChatIndent>
      <Button size="sm" data-testid="artifact-shelf-full" onClick={onOpen}>Open artifacts</Button>
    </ChatIndent>
  );
}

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
