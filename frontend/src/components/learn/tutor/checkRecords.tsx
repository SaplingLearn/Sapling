"use client";
// An answered check in the conversation (owner, 2026-12-06: "like another
// normal chat message"): the check's turn stays where it was posed, as the
// record, and its verdict is quiet lines inside the tutor's feedback turn —
// the first tutor turn after the student's answer (ChatPanel's `turnFoot`).
// Only when no tutor turn followed the answer does the verdict stand alone,
// as a turn of its own after the record.
import React from "react";
import { TutorRow, type ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopCredit, LoopCreditReason } from "@/lib/api";
import { CheckCard } from "../CheckCard";
import { VerdictSlot } from "../verdict/VerdictCard";
import { CountsToward } from "./ChatParts";
import { verdictHosts, type AnsweredCheck } from "./answered";

type Graded = { verdict: string; nodeId: string | null; credit?: LoopCredit | null; reasons?: LoopCreditReason[]; correctOption?: string | null };

const noop = () => {};

/** The log's answered checks: `turnFoot` (a verdict under its feedback) and
 *  `answered` (a check's record, under the turn that posed it). `holdLast`:
 *  the latest verdict's confident miss holds the next step (W2.5). */
export function checkRecords<V extends Graded>(list: readonly AnsweredCheck<V>[], messages: readonly ChatMsg[], { chat, holdLast }: {
  /** A chat's quick check: its verdict says what it counted toward. */
  chat: boolean;
  holdLast: boolean;
}) {
  const verdict = (r: AnsweredCheck<V>) => (
    <VerdictSlot key={r.key} verdict={r.verdict} concept={r.concept} before={r.before} after={r.after}
      held={holdLast && r === list[list.length - 1]}>
      {chat && <CountsToward concept={r.concept} />}
    </VerdictSlot>
  );
  const hosts = verdictHosts(messages, list);
  const hosted = new Set([...hosts.values()].flat().map((r) => r.key));
  return {
    turnFoot: (m: ChatMsg): React.ReactNode => hosts.get(m.id)?.map(verdict),
    answered: (r: AnsweredCheck<V>) => (
      <React.Fragment key={r.key}>
        <CheckCard item={r.item} conceptName={r.concept} draft={r.draft} setDraft={noop} busy={false} hint={null}
          hintBusy={false} hintRetry={false} ladder={r.ladder} onSubmit={noop} onIdk={noop} onHint={noop}
          answered={{ outcome: r.outcome, correctOption: r.verdict.correctOption ?? null }} />
        {!hosted.has(r.key) && <TutorRow>{verdict(r)}</TutorRow>}
      </React.Fragment>
    ),
  };
}
