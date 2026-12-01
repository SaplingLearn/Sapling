"use client";
/**
 * Preferences → Quiz: Length / Difficulty / Answers / Format, stored in the
 * same client prefs as Adjust (`lib/quiz/prefs.ts`). No `user_settings`
 * columns. Hidden when `hide_quiz` is on (W7.D2 / W7.9).
 */
import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { useFlag } from "@/context/FlagsContext";
import { defaultConfigFor, type SessionConfig } from "@/lib/quiz/machine";
import { FEEDBACK_LABELS, FEEDBACK_MODES, loadPrefs, savePrefs } from "@/lib/quiz/prefs";
import type { QuizPrefs } from "@/lib/quiz/types";
import { useQuizConfig } from "@/lib/quiz/useQuizConfig";

const FORMAT_LABELS: Record<string, string> = {
  multiple_choice: "Multiple choice",
  short_answer: "Short answer",
  numeric: "Numeric",
  symbolic: "Algebra",
  mixed: "Mixed",
};

function storedFrom(cfg: SessionConfig): QuizPrefs {
  return {
    count: cfg.count,
    difficulty: cfg.difficulty,
    feedback: cfg.feedback,
    sessionMode: cfg.sessionMode ?? "practice",
    ...(cfg.questionFormat ? { questionFormat: cfg.questionFormat } : {}),
  };
}

export function QuizPrefsSection() {
  const quizShown = useFlag("hide_quiz") !== "on";
  const { config } = useQuizConfig();
  const [prefs, setPrefs] = React.useState<QuizPrefs>(() => loadPrefs());
  // Re-validate remembered values once `/config` lands (invalid counts drop).
  // Key on the option lists — object identity alone would re-render forever if
  // a caller rebuilt `config` each paint.
  const configKey = config
    ? `${config.num_questions.options.join(",")}|${config.difficulties.join(",")}|${config.question_types.join(",")}`
    : "";
  // Adjusted during render, the way React resets state to a changed input:
  // each new key (the first one included) reloads the prefs once.
  const [loadedFor, setLoadedFor] = React.useState<string | null>(null);
  if (loadedFor !== configKey) {
    setLoadedFor(configKey);
    if (configKey) setPrefs(loadPrefs(config));
  }

  if (!quizShown) return null;

  const value = defaultConfigFor(config, prefs);
  const remember = (next: SessionConfig) => {
    const stored = storedFrom(next);
    savePrefs(stored);
    setPrefs(stored);
  };

  return (
    <div data-testid="settings-quiz-prefs" className="mt-7">
      <div className="text-md font-semibold mb-1">Quiz</div>
      <div className="text-xs text-text-dim mb-2">
        Defaults for new quizzes on this device. Same choices as Adjust on Quiz home.
      </div>

      <div className="flex justify-between items-center py-4 px-0 border-b border-b-border gap-5">
        <div>
          <div className="text-md font-medium">Length</div>
          <div className="text-xs text-text-dim mt-0.5">
            How many questions a new quiz starts with.
          </div>
        </div>
        <div className="min-w-45">
          <CustomSelect
            ariaLabel="Quiz length"
            size="sm"
            value={String(value.count)}
            onChange={v => remember({ ...value, count: Number(v) })}
            options={(config?.num_questions.options ?? [value.count]).map(n => ({
              value: String(n),
              label: `${n} questions`,
            }))}
            testId="settings-quiz-length"
          />
        </div>
      </div>

      <div className="flex justify-between items-center py-4 px-0 border-b border-b-border gap-5">
        <div>
          <div className="text-md font-medium">Difficulty</div>
        </div>
        <div className="min-w-45">
          <CustomSelect
            ariaLabel="Quiz difficulty"
            size="sm"
            value={value.difficulty}
            onChange={difficulty => remember({ ...value, difficulty })}
            options={(config?.difficulties ?? [value.difficulty]).map(d => ({
              value: d,
              label: d[0].toUpperCase() + d.slice(1),
            }))}
            testId="settings-quiz-difficulty"
          />
        </div>
      </div>

      <div className="flex justify-between items-center py-4 px-0 border-b border-b-border gap-5">
        <div>
          <div className="text-md font-medium">Answers</div>
          <div className="text-xs text-text-dim mt-0.5">
            When you see whether each answer was right.
          </div>
        </div>
        <div className="min-w-45">
          <CustomSelect
            ariaLabel="Quiz answers"
            size="sm"
            value={value.feedback}
            onChange={feedback => remember({ ...value, feedback: feedback as SessionConfig["feedback"] })}
            options={FEEDBACK_MODES.map(m => ({ value: m, label: FEEDBACK_LABELS[m] }))}
            testId="settings-quiz-answers"
          />
        </div>
      </div>

      {config && config.question_types.length > 1 && (
        <div className="flex justify-between items-center py-4 px-0 border-b border-b-border gap-5">
          <div>
            <div className="text-md font-medium">Format</div>
            <div className="text-xs text-text-dim mt-0.5">
              Answer format mix — Mixed is question types, not a content style.
            </div>
          </div>
          <div className="min-w-45">
            <CustomSelect
              ariaLabel="Quiz format"
              size="sm"
              value={value.questionFormat ?? "multiple_choice"}
              onChange={questionFormat => remember({ ...value, questionFormat })}
              options={config.question_types.map(format => ({
                value: format,
                label: FORMAT_LABELS[format] ?? format,
              }))}
              testId="settings-quiz-format"
            />
          </div>
        </div>
      )}
    </div>
  );
}
