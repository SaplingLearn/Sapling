"use client";
/**
 * Preferences → Quiz, when quiz v2 is on: "Hints and skip", saved per user
 * (`/api/quiz/v2/prefs`). Ported from the Settings v2 prototype. It replaces
 * the old quiz's block (length / difficulty / answers / format), whose
 * defaults only the old Adjust panel reads.
 */
import React from "react";

import { useToast } from "@/components/ToastProvider";
import { useUser } from "@/context/UserContext";
import { cn } from "@/lib/cn";
import { fetchQuizV2Prefs, saveQuizV2Prefs } from "@/lib/quizV2/prefs";

const OPTIONS = [
  { skipAnytime: false, label: "Hints before skip", help: "Skip unlocks after you use all 3 hints on a question." },
  { skipAnytime: true, label: "Skip anytime", help: "Skip is always available, with no hints needed first." },
] as const;

export function QuizV2PrefsSection() {
  const { userId } = useUser();
  const toast = useToast();
  const [skipAnytime, setSkipAnytime] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  // What the server last confirmed, so a failed save puts back the truth and
  // not whatever the previous optimistic pick was.
  const confirmed = React.useRef(false);
  const seq = React.useRef(0);
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);

  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    fetchQuizV2Prefs(userId)
      .then(p => {
        if (!live) return;
        confirmed.current = p.skip_anytime;
        setSkipAnytime(p.skip_anytime);
      })
      // A failed read leaves the default showing; the control still works.
      .catch(err => console.error("quiz v2 prefs load", err))
      .finally(() => live && setLoaded(true));
    return () => {
      live = false;
    };
  }, [userId]);

  const pick = (next: boolean) => {
    if (!userId || !loaded || next === skipAnytime) return;
    const mine = ++seq.current;
    setSkipAnytime(next);
    saveQuizV2Prefs(userId, { skip_anytime: next })
      .then(p => {
        confirmed.current = p.skip_anytime;
      })
      .catch(err => {
        console.error("quiz v2 prefs save", err);
        if (seq.current !== mine) return;
        setSkipAnytime(confirmed.current);
        toast.error("Couldn't save that setting, so it's been changed back. Please try again.");
      });
  };

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const j = (i + step + OPTIONS.length) % OPTIONS.length;
    refs.current[j]?.focus();
    pick(OPTIONS[j].skipAnytime);
  };

  return (
    <div data-testid="quiz-v2-prefs">
      <h2 className="h-serif text-2xl mt-10 mb-1">Quiz</h2>
      <div className="flex justify-between items-start gap-5 py-4 border-b border-b-border">
        <div className="min-w-0">
          <div className="text-md font-medium" id="quiz-v2-prefs-label">Hints and skip</div>
          <div className="flex flex-col gap-1 text-xs text-text-dim mt-1.5">
            {OPTIONS.map(o => (
              <span key={o.label}>
                <span className="font-semibold text-text">{o.label}:</span> {o.help}
              </span>
            ))}
          </div>
        </div>
        <div
          role="radiogroup"
          aria-labelledby="quiz-v2-prefs-label"
          data-testid="quiz-v2-prefs-group"
          className="inline-flex shrink-0 bg-bg-soft rounded-[var(--r-full)] p-[3px] gap-0.5"
        >
          {OPTIONS.map((o, i) => {
            const on = o.skipAnytime === skipAnytime;
            return (
              <button
                key={o.label}
                ref={el => {
                  refs.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on ? 0 : -1}
                disabled={!loaded}
                data-testid={o.skipAnytime ? "quiz-v2-prefs-skip-anytime" : "quiz-v2-prefs-hints-first"}
                onClick={() => pick(o.skipAnytime)}
                onKeyDown={e => onKeyDown(e, i)}
                className={cn(
                  "rounded-[var(--r-full)] border-0 px-[15px] py-[7px] text-[13px] whitespace-nowrap font-sans cursor-pointer disabled:cursor-default",
                  "[transition:background-color_200ms_ease,color_200ms_ease,box-shadow_200ms_ease,border-color_200ms_ease,transform_160ms_ease]",
                  on ? "bg-accent text-accent-fg font-semibold" : "bg-transparent text-text-dim font-medium",
                )}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
