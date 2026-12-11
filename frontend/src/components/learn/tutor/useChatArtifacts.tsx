"use client";
// A chat's (or a plan session's) artifacts in its conversation
// (docs/design/tutor-artifacts-in-chat.md): the student asks, the Tutor makes
// it before its reply. While it is made, "Making a cheat sheet…" under the
// student's message; once made, its "Open beside" card under the reply (and in
// the pane's This session list); "which one?" asks offer the choices as chips
// under the reply. A failure shows nothing more (the reply says it), but a
// full shelf: "Open artifacts" under the reply, where one is deleted.
//
// LoopLearn wires three seams: `turn.handlers` into a streamed turn's
// handlers, `turn.served` when a turn's reply lands (it names that reply's
// message), `turn.restore` on a session's messages read (their times place the
// cards again after a reload). `view` draws it all for the log.
import React, { useMemo, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { ChatArtifactRow, LoopArtifactMaking, LoopTurnArtifact, StreamChatHandlers } from "@/lib/api";
import type { Artifact } from "../chat/artifacts/model";
import { artifactIdOf } from "../chat/artifacts/useCourseArtifacts";
import { placeRows, pickText } from "./chatArtifacts";
import { ArtifactAsk, ArtifactMaking, BesideCards, ShelfFull, TurnArtifactCards, type InChatContext } from "./TurnArtifacts";
import { ArtifactCard } from "../chat/artifacts/ArtifactCard";

type Choice = { kind: string; label: string };
type Held = {
  /** What is being made right now (the turn's `progress` step `artifact`). */
  making: LoopArtifactMaking | null;
  /** Rows made on this screen (the pane lists them at once). */
  rows: ChatArtifactRow[];
  /** Row id → the reply message it was made for. */
  live: Record<string, string>;
  /** Made during the turn under way, its reply not in yet. */
  pending: string[];
  /** Reply message id → the "which one?" choices it offered, and the
   *  server's topic for them ("" for none). */
  asks: Record<string, { choices: Choice[]; topic: string }>;
  /** Message id → `created_at`, from the session's messages read. */
  times: Record<string, string>;
  /** Reply message ids whose turn found the course's shelf full. */
  full: Record<string, true>;
};
const EMPTY: Held = { making: null, rows: [], live: {}, pending: [], asks: {}, times: {}, full: {} };

let replySeq = 0;

const withRow = (rows: ChatArtifactRow[], row: ChatArtifactRow) => (rows.some((r) => r.id === row.id) ? rows : [...rows, row]);

export type ChatArtifactsTurn = {
  /** A streamed turn's artifact handlers (only while `accepts()` the turn's events). */
  handlers: (accepts: () => boolean) => Pick<StreamChatHandlers, "onArtifact" | "onArtifactMaking">;
  /** A turn's reply is landing: what its message carries (its id, when the
   *  turn made or asked something, so the card or chips go under it). */
  served: (artifact: LoopTurnArtifact | undefined) => Partial<ChatMsg>;
  /** A session's messages, read: their times (for placing cards), passed through. */
  restore: <T extends { id: string; created_at?: string | null }>(rows: T[]) => T[];
};

export type ChatArtifactsViewInput = {
  sessionId: string | null;
  /** The log as shown. */
  messages: readonly ChatMsg[];
  /** The stored rows, the course's and the ones made here (`useSessionArtifacts().made`). */
  rows: readonly ChatArtifactRow[];
  artifacts: readonly Artifact[];
  /** The artifact open beside the chat, if any. */
  openId: string | null;
  onOpen: (id: string) => void;
  /** Send a chip's pick as the student's message. */
  onPick: (text: string) => void;
  /** Open the artifacts pane on its list (where one is deleted); absent where there is no pane. */
  onOpenList?: () => void;
  /** A turn is under way. */
  streaming: boolean;
  /** Who answers what is taken in the chat, and whether the chat takes answers now. */
  inChat: Omit<InChatContext, "live">;
};

export function useChatArtifacts() {
  const [held, setHeld] = useState<Held>(EMPTY);
  const turn = useMemo<ChatArtifactsTurn>(() => ({
    handlers: (accepts) => {
      setHeld((h) => (h.making || h.pending.length > 0 ? { ...h, making: null, pending: [] } : h));
      return {
        onArtifactMaking: (m) => { if (accepts()) setHeld((h) => ({ ...h, making: m })); },
        onArtifact: (a) => {
          if (!accepts()) return;
          const row = a.status === "made" ? a.row : null;
          setHeld((h) => (row ? { ...h, making: null, rows: withRow(h.rows, row), pending: [...h.pending.filter((x) => x !== row.id), row.id] }
            : { ...h, making: null }));
        },
      };
    },
    served: (artifact) => {
      if (artifact?.status === "failed" && artifact.reason === "full") {
        // the reply says where to delete one; its button opens the list
        const id = `assistant-artifact-${Date.now()}-${++replySeq}`;
        setHeld((h) => ({ ...h, making: null, full: { ...h.full, [id]: true } }));
        return { id };
      }
      if (!artifact || artifact.status === "failed") {
        setHeld((h) => (h.making ? { ...h, making: null } : h));
        return {};
      }
      const id = `assistant-artifact-${Date.now()}-${++replySeq}`;
      if (artifact.status === "made") {
        // what the turn made goes under its reply (a stream's `artifact` event came first)
        const row = artifact.row;
        setHeld((h) => ({ ...h, making: null, rows: withRow(h.rows, row), pending: [],
          live: { ...h.live, ...Object.fromEntries([...h.pending, row.id].map((r) => [r, id])) } }));
      } else setHeld((h) => ({ ...h, making: null, asks: { ...h.asks, [id]: { choices: artifact.choices, topic: artifact.topic } } }));
      return { id };
    },
    restore: (rows) => {
      const times = Object.fromEntries(rows.flatMap((m) => (m.created_at ? [[m.id, m.created_at]] : [])));
      setHeld((h) => ({ ...h, times: { ...h.times, ...times } }));
      return rows;
    },
  }), []);

  const view = (v: ChatArtifactsViewInput) => chatArtifactsView(held, v);
  return { rows: held.rows, turn, view };
}

/** The log's pieces: what goes under a message, at the log's end while a
 *  turn is under way, and the session's artifacts placed nowhere. */
export function chatArtifactsView(held: Held, v: ChatArtifactsViewInput) {
  const placed = placeRows({ rows: v.rows, sessionId: v.sessionId, live: held.live, times: held.times, messages: v.messages });
  const byId = new Map(v.artifacts.map((a) => [a.id, a]));
  const rowsById = new Map(v.rows.map((r) => [r.id, r]));
  const pendingRows = v.streaming ? held.pending.flatMap((id) => rowsById.get(id) ?? held.rows.filter((r) => r.id === id)) : [];
  const pendingIds = pendingRows.map(artifactIdOf);
  const inChat: InChatContext = { ...v.inChat, live: new Set([...Object.keys(held.live), ...held.pending]) };
  const lastUser = [...v.messages].reverse().find((m) => m.role === "user")?.id ?? null;
  const last = v.messages[v.messages.length - 1]?.id ?? null;
  const cards = (rows: readonly ChatArtifactRow[]) => (rows.length > 0
    ? <TurnArtifactCards rows={rows} artifacts={byId} openId={v.openId} onOpen={v.onOpen} inChat={inChat} /> : null);

  const askOf = (id: string) => {
    const ask = held.asks[id];
    if (!ask || id !== last) return null; // the student has said something since
    return <ArtifactAsk choices={ask.choices} disabled={v.streaming} onPick={(label) => v.onPick(pickText(label, ask.topic))} />;
  };
  const loose = v.messages.length === 0 ? [] : v.artifacts.filter((a) => !placed.ids.has(a.id) && !pendingIds.includes(a.id));
  return {
    /** An artifact's card in the log (the plan's, the summary's), opening it in the pane. */
    card: (id: string): React.ReactNode => {
      const a = byId.get(id);
      return a ? <ArtifactCard a={a} open={v.openId === id} onOpen={() => v.onOpen(id)} /> : null;
    },
    after: (m: ChatMsg): React.ReactNode => {
      const making = v.streaming && held.making && m.id === lastUser ? <ArtifactMaking making={held.making} /> : null;
      const under = cards(placed.under.get(m.id) ?? []);
      const ask = askOf(m.id);
      const full = held.full[m.id] && m.id === last && v.onOpenList ? <ShelfFull onOpen={v.onOpenList} /> : null;
      return making || under || ask || full ? <>{making}{under}{ask}{full}</> : null;
    },
    /** Made in the turn under way: under its reply as it streams in (the log's end). */
    tail: (): React.ReactNode => cards(pendingRows),
    /** The artifacts placed under no message (and not in the turn under way);
     *  none while the log is still empty (its messages are being read). */
    loose,
    /** The session's own loose ones as cards (a wrapped-up session's log ends with them). */
    looseCards: <BesideCards artifacts={loose.filter((a) => !!v.sessionId && "sessionId" in a && a.sessionId === v.sessionId)} openId={v.openId} onOpen={v.onOpen} />,
  };
}
