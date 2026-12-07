"use client";

/**
 * `dialogue` (§4.15), drawn as the simulation draws it (`Quiz Simulation.dc.html`
 * :557): a card with the classmate's name over a thread of bubbles (theirs in
 * the info blue on the left, the student's in forest green on the right), and
 * under it a reply box with a Send key.
 *
 * Enter sends the reply, as the simulation's `draftKey` does (takeover §4 left
 * this one to the type); Shift+Enter writes a new line. The keypress stops here
 * so the session's own "Enter checks" never also fires.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord } from "./contract";
import { WrittenBox } from "./TypeAText";

/** Spec §4.15: at most six student turns, and Finish after the first. */
export const DIALOGUE_MAX_TURNS = 6;

export interface Turn {
  /** `speaker` on the wire — the server's field name (§4.15). */
  role: "student" | "persona";
  text: string;
}

export function turnsOf(draft: Draft): Turn[] {
  return asArray(draft?.transcript)
    .map((t) => {
      const row = asRecord(t);
      return {
        // `speaker` is the server's field name; `role` was this
        // component's own and matched nothing, so a posted transcript was
        // refused and no turn ever counted as the student's.
        role: row.speaker === "student" ? ("student" as const) : ("persona" as const),
        text: String(row.text ?? ""),
      };
    })
    .filter((t) => t.text);
}

export function studentTurns(draft: Draft): number {
  return turnsOf(draft).filter((t) => t.role === "student").length;
}

export function DialogueQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const persona = String(payload.persona ?? "A classmate");
  const opening = String(payload.opening ?? "");
  const turns = turnsOf(draft);
  const used = studentTurns(draft);
  const spent = used >= DIALOGUE_MAX_TURNS;
  const [reply, setReply] = React.useState("");

  const send = () => {
    if (locked || spent || !reply.trim()) return;
    onDraft({
      ...asRecord(draft),
      transcript: [
        ...turns.map((t) => ({ speaker: t.role, text: t.text })),
        { speaker: "student", text: reply.trim() },
      ],
    });
    setReply("");
  };

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-dialogue">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-bg-panel p-5">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-full bg-info-soft text-base font-bold text-info"
          >
            {persona.trim().charAt(0).toUpperCase()}
          </span>
          <span
            className="text-sm font-bold tracking-widest text-info uppercase"
            data-testid="quiz-v2-dialogue-persona"
          >
            {persona}
          </span>
        </div>
        {opening && (
          <div
            className="max-w-[80%] self-start rounded-2xl bg-info-soft px-4 py-2.5 text-lg leading-snug text-text"
            data-testid="quiz-v2-dialogue-opening"
          >
            {opening}
          </div>
        )}
        <div className="flex flex-col gap-3" role="log" aria-label={`Conversation with ${persona}`}>
          {turns.map((turn, i) => (
            <div
              key={i}
              className={cn(
                "max-w-[80%] rounded-2xl px-4 py-2.5 text-lg leading-snug",
                turn.role === "student"
                  ? "self-end bg-brand-forest text-bg"
                  : "self-start bg-info-soft text-text",
              )}
              data-role={turn.role}
              data-testid={`quiz-v2-turn-${i}`}
            >
              <span className="sr-only">{turn.role === "student" ? "You: " : `${persona}: `}</span>
              {turn.text}
            </div>
          ))}
        </div>
      </div>
      {!locked && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start gap-2.5">
            <WrittenBox
              value={reply}
              onChange={setReply}
              locked={spent}
              label={`Reply to ${persona}`}
              testid="quiz-v2-dialogue-reply"
              rows={1}
              counter={false}
              placeholder="Reply to your classmate"
              className="min-w-0 flex-1"
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                // Enter in this box is Send, never the session's Check.
                event.preventDefault();
                event.stopPropagation();
                send();
              }}
            />
            <button
              type="button"
              onClick={send}
              disabled={spent || !reply.trim()}
              className={cn(
                "h-12 rounded-quiz border border-info bg-info px-5 text-base font-bold text-bg",
                "[--raise:var(--raise-info)] disabled:opacity-50",
                q.raised,
              )}
              data-testid="quiz-v2-dialogue-send"
            >
              Send
            </button>
          </div>
          <span className="text-xs text-text-muted" data-testid="quiz-v2-dialogue-turns">
            {spent
              ? "That is all six turns — finish when you are ready."
              : `Turn ${used + 1} of ${DIALOGUE_MAX_TURNS}`}
          </span>
        </div>
      )}
    </div>
  );
}

export function dialogueAnswered(draft: Draft): boolean {
  // §4.15: Finish enables after ONE student turn. A conversation that
  // corrected the misunderstanding in a sentence is a complete answer, and
  // demanding more would reward padding.
  return studentTurns(draft) >= 1;
}
