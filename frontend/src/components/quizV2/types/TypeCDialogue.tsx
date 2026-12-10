"use client";

/**
 * `dialogue` (§4.15): the classmate's name over a thread of bubbles (theirs
 * on the left, the student's tinted on the right), and under it a reply box
 * with the app's primary button to send it. Once the conversation is marked,
 * the rubric and a model answer follow it.
 *
 * Enter sends the reply, as the simulation's `draftKey` does (takeover §4 left
 * this one to the type); Shift+Enter writes a new line. The keypress stops here
 * so the session's own "Enter checks" never also fires.
 */

import React from "react";

import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

import s from "../quizV2.module.css";
import type { DialogueTurn, Draft, TypeProps } from "./contract";
import { asArray, asRecord } from "./contract";
import { EdgeBox, Note, PartLabel, TypeRoot } from "./shared";
import { VerdictLine, verdictOf } from "./tone";
import { ModelAnswer, RubricList, WrittenBox } from "./TypeAText";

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

/** A bubble. Theirs sits left on the quiet ground, the student's right on
 *  the accent tint; each leaves a gutter on its far side so the two voices
 *  never run the full width. */
const BUBBLE = "rounded-md px-3 py-2 text-base leading-snug text-text";
const THEIRS = cn(BUBBLE, "mr-8 self-start bg-bg-subtle");
const MINE = cn(BUBBLE, "ml-8 self-end bg-accent-soft");

/** The three dots while the classmate is typing, each a beat behind the last. */
const TYPING_DELAYS_MS = [0, 150, 300];

function Thread({
  persona,
  opening,
  turns,
  typing,
}: {
  persona: string;
  opening: string;
  turns: Turn[];
  typing: boolean;
}) {
  return (
    <EdgeBox className="flex flex-col gap-3">
      <PartLabel>
        <span data-testid="quiz-v2-dialogue-persona">{persona}</span>
      </PartLabel>
      {opening && (
        <div className={THEIRS} data-testid="quiz-v2-dialogue-opening">
          {opening}
        </div>
      )}
      <div className="flex flex-col gap-3" role="log" aria-label={`Conversation with ${persona}`}>
        {turns.map((turn, i) => (
          <div
            key={i}
            className={turn.role === "student" ? MINE : THEIRS}
            data-role={turn.role}
            data-testid={`quiz-v2-turn-${i}`}
          >
            <span className="sr-only">{turn.role === "student" ? "You: " : `${persona}: `}</span>
            {turn.text}
          </div>
        ))}
        {typing && (
          <div
            className={cn(THEIRS, "flex items-center gap-1.5 py-3")}
            role="status"
            data-testid="quiz-v2-dialogue-typing"
          >
            <span className="sr-only">{persona} is typing</span>
            {TYPING_DELAYS_MS.map((delay) => (
              <span
                key={delay}
                aria-hidden="true"
                className={cn("size-2 rounded-full bg-text-muted", s.dot)}
                // Runtime: each dot's own delay.
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </div>
        )}
      </div>
    </EdgeBox>
  );
}

export function DialogueQuestion(props: TypeProps) {
  const { payload, draft, locked, result } = props;
  const persona = String(payload.persona ?? "A classmate");
  const turns = turnsOf(draft);
  const used = studentTurns(draft);
  const spent = used >= DIALOGUE_MAX_TURNS;
  const [reply, setReply] = React.useState("");
  const { typing, say } = useClassmate(props);
  // The conversation is marked as a whole: its verdict, in words, under it.
  const verdict = verdictOf(result);

  const send = () => {
    // One line at a time: the classmate answers before the next is sent.
    if (locked || spent || typing || !reply.trim()) return;
    say(reply.trim());
    setReply("");
  };

  return (
    <TypeRoot testid="quiz-v2-dialogue">
      <Thread
        persona={persona}
        opening={String(payload.opening ?? "")}
        turns={turns}
        typing={typing && !locked}
      />
      {!locked && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-start gap-2">
            <WrittenBox
              value={reply}
              onChange={setReply}
              disabled={spent}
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
            <Button
              variant="primary"
              size="lg"
              onClick={send}
              disabled={spent || typing || !reply.trim()}
              data-testid="quiz-v2-dialogue-send"
            >
              Send
            </Button>
          </div>
          <Note testid="quiz-v2-dialogue-turns">
            {spent
              ? "That is all six turns — finish when you are ready."
              : `Turn ${used + 1} of ${DIALOGUE_MAX_TURNS}`}
          </Note>
        </div>
      )}
      {verdict && <VerdictLine verdict={verdict} testid="quiz-v2-dialogue-verdict" />}
      <RubricList result={result} testid="quiz-v2-dialogue-rubric" />
      <ModelAnswer result={result} testid="quiz-v2-dialogue-model" />
    </TypeRoot>
  );
}

export function dialogueAnswered(draft: Draft): boolean {
  // §4.15: Finish enables after ONE student turn. A conversation that
  // corrected the misunderstanding in a sentence is a complete answer, and
  // demanding more would reward padding.
  return studentTurns(draft) >= 1;
}
