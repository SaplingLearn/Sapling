"use client";
/**
 * Preferences → Quiz: "Hints and skip", saved per user
 * (`/api/quiz/v2/prefs`). Ported from the Settings v2 prototype. Hidden when
 * `hide_quiz` is on, as the quiz's nav row is.
 */
import React from "react";

import { useToast } from "@/components/ToastProvider";
import { useFlag } from "@/context/FlagsContext";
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
  const quizShown = useFlag("hide_quiz") !== "on";
  const [skipAnytime, setSkipAnytime] = React.useState(false);
  const [loaded, setLoaded] = React.useState(false);
  // What the server last confirmed, so a failed save puts back the truth and
  // not whatever the previous optimistic pick was.
  const confirmed = React.useRef(false);
  const seq = React.useRef(0);
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);

  React.useEffect(() => {
    if (!userId || !quizShown) return;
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
  }, [userId, quizShown]);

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

  if (!quizShown) return null;

  // The row is Settings' own (`SettingRow`: the name and its help on the left,
  // the control on the right), and the control is `ui/Toggle`'s small pill
  // drawn by hand: Toggle is a group of pressed buttons with no disabled
  // state, and this one is a radiogroup that waits for its first load.
  return (
    <div data-testid="quiz-v2-prefs">
      <h2 className="h-serif text-2xl mt-10 mb-1">Quiz</h2>
      <div className="flex justify-between items-center gap-x-5 gap-y-2.5 flex-wrap py-3.5">
        <div className="flex-[1_1_--spacing(50)] min-w-0">
          <div className="text-md font-medium" id="quiz-v2-prefs-label">Hints and skip</div>
          <div className="flex flex-col gap-0.5 text-xs text-text-dim mt-0.5">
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
          className="isolate inline-flex shrink-0 flex-wrap bg-bg-soft rounded-full p-0.75 gap-0.5"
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
                  "rounded-full border-0 px-3 py-1.25 text-sm whitespace-nowrap font-sans cursor-pointer disabled:cursor-default",
                  "[transition:color_var(--dur-fast)_var(--ease),background-color_var(--dur-fast)_var(--ease)]",
                  // The chosen option is a raised panel-coloured pill on the
                  // soft track, as every other pick-one row on this page is.
                  on ? "bg-bg-panel shadow-sm text-text font-semibold" : "bg-transparent text-text-dim font-medium hover:text-text",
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
