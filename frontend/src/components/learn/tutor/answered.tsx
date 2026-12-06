"use client";
// Chat.dc.html keeps every graded check IN the conversation once it is
// answered: the check's turn stays where it was posed, as the record (the pick
// locked and marked, the hints taken), and its verdict is quiet lines under
// the tutor's feedback (`verdictHosts`). LoopLearn notes the check when the
// answer is sent (`posed`) and files it when the verdict lands (`settle`).
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { LoopCheckItem, LoopLearnerState, LoopProbeItem } from "@/lib/api";
import type { ChatMsg } from "../../chat/ChatPanel";
import type { OptionOutcome } from "../OptionList";
import type { HintLadderView } from "../question/HintLadder";
import type { Draft } from "../loopShared";
import { CONFIDENCE_LEVELS } from "../ConfidenceControl";
import { modalOpen } from "../modalOpen";

type VerdictState = { verdict: string; nodeId: string | null; credit?: unknown; reasons?: unknown };

export type AnsweredCheck<V extends VerdictState = VerdictState> = {
  key: string;
  /** The message that posed it (its row in the log); null when not in the log. */
  anchor: string | null;
  /** The student's answer, as its message in the log (the feedback follows it). */
  answerId: string | null;
  item: LoopCheckItem;
  draft: Draft;
  ladder: HintLadderView;
  concept: string | null;
  idk: boolean;
  outcome: OptionOutcome;
  verdict: V;
  /** The learner state when it was sent, and once graded (the verdict's skill line). */
  before: Record<string, LoopLearnerState>;
  after: Record<string, LoopLearnerState>;
};

type Posed = Pick<AnsweredCheck, "anchor" | "answerId" | "item" | "draft" | "ladder" | "concept" | "idk">;

/** The last tutor row that carries `text` (a check's pose), else null. */
export function poseRow(messages: readonly ChatMsg[], text: string | undefined): string | null {
  if (!text) return null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "assistant" && messages[i].content === text) return messages[i].id;
  }
  return null;
}

/** Where each answered check's verdict goes: the first tutor turn after the
 *  student's answer (the feedback), by that turn's id. A check whose answer
 *  has no tutor turn after it in the log has none (its verdict stands alone). */
export function verdictHosts<C extends Pick<AnsweredCheck, "key" | "answerId">>(messages: readonly ChatMsg[], checks: readonly C[]): Map<string, C[]> {
  const hosts = new Map<string, C[]>();
  for (const c of checks) {
    const at = c.answerId ? messages.findIndex((m) => m.id === c.answerId) : -1;
    const host = at < 0 ? undefined : messages.slice(at + 1).find((m) => m.role === "assistant" && !m.visuallyHidden && !m.crisisSupport);
    if (host) hosts.set(host.id, [...(hosts.get(host.id) ?? []), c]);
  }
  return hosts;
}

/** The rows an answered check's turn already shows (its pose and its hints):
 *  kept in the log, visually hidden, so nothing renders twice. */
export function shownInChecks(checks: readonly Pick<AnsweredCheck, "anchor" | "ladder">[]): { ids: Set<string>; texts: Set<string> } {
  const ids = new Set<string>(), texts = new Set<string>();
  for (const c of checks) {
    if (c.anchor) ids.add(c.anchor);
    for (const s of c.ladder.steps) texts.add(s.reply);
  }
  return { ids, texts };
}

/** "B. A value and a pointer · Fairly sure": an answer as the student's bubble. */
export function answerLine(item: { format: string; options?: { letter: string; text: string }[] | null }, draft: Draft, idk: boolean): string {
  if (idk) return "I don't know";
  const sure = draft.confidence ? ` · ${CONFIDENCE_LEVELS.find((c) => c.level === draft.confidence)?.label ?? ""}` : "";
  if (item.format !== "mc_reason") return draft.answer;
  const text = item.options?.find((o) => o.letter === draft.option)?.text;
  return `${draft.option}${text ? `. ${text}` : ""}${sure}`;
}

export function useAnsweredChecks<V extends VerdictState>() {
  const [list, setList] = useState<AnsweredCheck<V>[]>([]);
  const pending = useRef<Posed | null>(null);
  const posed = useCallback((p: Posed) => { pending.current = p; }, []);
  /** The verdict landed: file the check it was for. */
  const settle = useCallback((verdict: V, before: Record<string, LoopLearnerState>, after: Record<string, LoopLearnerState>) => {
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    const outcome: OptionOutcome = p.idk ? null : verdict.verdict === "correct" ? "correct" : "wrong";
    setList((prev) => [...prev, { ...p, key: `${p.item.question_hash}:${prev.length}`, outcome, verdict, before, after }]);
  }, []);
  const clear = useCallback(() => { pending.current = null; setList([]); }, []);
  return { list, posed, settle, clear };
}

/** A check-in question once answered: kept in the log under the row it followed. */
export type AnsweredProbe = { key: string; anchor: string | null; item: LoopProbeItem; draft: Draft; number: number };

export function useAnsweredProbes() {
  const [list, setList] = useState<AnsweredProbe[]>([]);
  const add = useCallback((p: Omit<AnsweredProbe, "key">) => {
    setList((prev) => [...prev, { ...p, key: `${p.item.question_hash}:${prev.length}` }]);
  }, []);
  const clear = useCallback(() => setList([]), []);
  return { list, add, clear };
}

/** A written answer's box is the composer: a question newly posed for one
 *  takes focus there (spec §13 A135), as the card's own box used to. */
export function useTypedAnswerFocus(items: ({ question_hash: string; format: string } | null)[], composer: RefObject<HTMLTextAreaElement | null>) {
  const item = items.find((i) => i !== null) ?? null;
  const hash = item && item.format !== "mc_reason" ? item.question_hash : null;
  useLayoutEffect(() => {
    if (!hash || modalOpen()) return;
    composer.current?.focus({ preventScroll: true });
  }, [hash, composer]);
}
