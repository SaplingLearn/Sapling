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
import s from "../quizV2.module.css";
import type { DialogueTurn, Draft, TypeProps } from "./contract";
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

const onWire = (turns: Turn[]): DialogueTurn[] =>
  turns.map((t) => ({ speaker: t.role, text: t.text }));

/**
 * The classmate's reply, asked for after each of the student's turns.
 *
 * The student's line goes into the draft at once: it is their answer, and
 * it must be there if they press Check before the classmate has answered.
 * The reply is added when it arrives, and only if the conversation is
 * still where it was left: same question, not yet checked, and that line
 * still the last one. A reply that comes back to anything else is dropped.
 */
function useClassmate({ payload, draft, onDraft, locked, onAsk }: TypeProps) {
  const [typing, setTyping] = React.useState(false);
  const now = React.useRef({ payload, draft, locked });
  React.useEffect(() => {
    now.current = { payload, draft, locked };
  });
  const alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const say = (text: string) => {
    const earlier = onWire(turnsOf(draft));
    const said = [...earlier, { speaker: "student" as const, text }];
    onDraft({ ...asRecord(draft), transcript: said });
    if (!onAsk) return;
    const asked = payload;
    setTyping(true);
    onAsk(text, earlier)
      .catch(() => "")
      .then((answer) => {
        if (!alive.current) return;
        setTyping(false);
        const at = now.current;
        const still = turnsOf(at.draft).length === said.length;
        if (!answer.trim() || at.locked || at.payload !== asked || !still) return;
        onDraft({
          ...asRecord(at.draft),
          transcript: [...said, { speaker: "persona", text: answer.trim() }],
        });
      });
  };
  return { typing, say };
}

export function DialogueQuestion(props: TypeProps) {
  const { payload, draft, locked } = props;
  const persona = String(payload.persona ?? "A classmate");
  const opening = String(payload.opening ?? "");
  const turns = turnsOf(draft);
  const used = studentTurns(draft);
  const spent = used >= DIALOGUE_MAX_TURNS;
  const [reply, setReply] = React.useState("");
  const { typing, say } = useClassmate(props);

  const send = () => {
    // One line at a time: the classmate answers before the next is sent.
    if (locked || spent || typing || !reply.trim()) return;
    say(reply.trim());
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
          {typing && !locked && (
            <div
              className="flex items-center gap-1.5 self-start rounded-2xl bg-info-soft px-4 py-3.5"
              role="status"
              data-testid="quiz-v2-dialogue-typing"
            >
              <span className="sr-only">{persona} is typing</span>
              {[0, 150, 300].map((delay) => (
                <span
                  key={delay}
                  aria-hidden="true"
                  className={cn("size-2 rounded-full bg-info", s.dot)}
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </div>
          )}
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
              disabled={spent || typing || !reply.trim()}
              className={cn(
                "h-12 rounded-quiz border border-info bg-info px-5 text-base font-bold text-bg",
                "[--raise:var(--raise-info)] disabled:border-bg-subtle disabled:bg-bg-subtle disabled:text-ink-400",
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
