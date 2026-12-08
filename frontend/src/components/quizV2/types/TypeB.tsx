"use client";

/**
 * Exam-style types (Phase 3 step 6; spec §4.5–§4.10):
 * data, passage, design, scenario, why, case.
 *
 * What these share is a STEM — a chart, a source, a situation — that several
 * questions hang off, and the rule that makes that safe: every part stands
 * alone. §4.0 and §4.10 both say it, and it is why a wrong answer on part 1
 * never blocks part 2. A later part that needs an earlier result states that
 * result in its own prompt.
 *
 * The multi-part types (`data`, `passage`, `design`, `case`) all answer into
 * the same shape — a record keyed by part — so "every part answered" is one
 * predicate rather than four.
 */

import React from "react";

import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { Chart, parseChart } from "./Chart";
import { ChoiceGroup, PartHeader, partLabel, partSpoken, wordCount } from "./shared";
import { ModelAnswer, StemBox, WrittenBox, clipChars, markOf } from "./TypeAText";

// ── parts, shared by the multi-part types ──────────────────────────────────

/** Spec §4.8: a scenario needs six words before Check lights up. */
export const SCENARIO_MIN_WORDS = 6;

function partsAnswered(draft: Draft, count: number): boolean {
  if (count === 0) return false;
  const parts = asRecord(draft?.parts);
  // EVERY part. Each is marked on its own (§4.10 averages them), so
  // submitting with one blank throws that part's mark away.
  return Array.from({ length: count }, (_, i) => parts[String(i)]).every(
    (value) => isIndex(value) || hasText(value),
  );
}

function setPart(draft: Draft, index: number, value: number | string) {
  return { parts: { ...asRecord(draft?.parts), [String(index)]: value } };
}

/** The right answer for one part, once marked. */
function partKey(result: TypeProps["result"], index: number): number[] | null {
  const keys = asArray(result?.key?.parts);
  const entry = asRecord(keys[index]);
  const correct = entry.correct;
  return isIndex(correct) ? [correct as number] : null;
}

// ── data (§4.5) ────────────────────────────────────────────────────────────

export function DataQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const chart = parseChart(payload.chart);
  const options = asArray(payload.options).map((o) => String(o ?? ""));
  const selected = draft?.selected;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-data">
      {chart ? (
        <Chart chart={chart} />
      ) : (
        // A `data` item whose chart would not parse is still a question with
        // a prompt: saying so beats an empty frame the student cannot
        // interpret, and the report button is right there.
        <p className="text-md text-text-dim" data-testid="quiz-v2-chart-missing">
          This chart could not be drawn. You can report the question from the feedback card.
        </p>
      )}
      {options.length > 0 && (
        <ChoiceGroup
          options={options}
          picked={isIndex(selected) ? [selected as number] : []}
          onPick={(index) => onDraft({ selected: index })}
          locked={locked}
          answerKey={isIndex(result?.key?.correct) ? [result?.key?.correct as number] : null}
          label="Choose one"
          testid="quiz-v2-data-options"
          // §7.3: the chart has already taken most of the column, so the
          // design pairs the options rather than stacking them. Two short
          // options read fine side by side; four stacked under a chart put
          // the last one under the footer.
          columns={chart ? 2 : 1}
          gap={12}
        />
      )}
    </div>
  );
}

export function dataAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const parts = asArray(payload.parts);
  if (parts.length > 0) return partsAnswered(draft, parts.length);
  return isIndex(draft?.selected);
}

// ── passage (§4.6) ─────────────────────────────────────────────────────────

interface PassagePart {
  kind: string;
  prompt: string;
  options: string[];
}

function passageParts(payload: Record<string, unknown>): PassagePart[] {
  return asArray(payload.parts).map((p) => {
    const row = asRecord(p);
    return {
      kind: String(row.kind ?? "choice"),
      prompt: String(row.prompt ?? ""),
      options: asArray(row.options).map((o) => String(o ?? "")),
    };
  });
}

export function PassageQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const sentences = asArray(payload.sentences).map((s) => String(s ?? ""));
  const starts = new Set(asArray(payload.paragraph_starts).map((n) => Number(n)));
  const parts = passageParts(payload);
  const answers = asRecord(draft?.parts);
  const evidencePart = parts.findIndex((p) => p.kind === "evidence");
  const chosenSentence = evidencePart >= 0 ? answers[String(evidencePart)] : undefined;
  // The sentence the key cites, once the key is on screen.
  const keySentence = evidencePart >= 0 ? (partKey(result, evidencePart)?.[0] ?? null) : null;

  return (
    // Two columns that scroll independently (§4.6): the source stays put
    // while the student scrolls their answers, because a student who has to
    // scroll the page to re-read a sentence loses their place in both.
    <div className="grid gap-5 md:grid-cols-[1.15fr_1fr]" data-testid="quiz-v2-passage">
      <div className="card max-h-100 overflow-y-auto px-5 py-4">
        <div className="mb-2.5 flex items-baseline justify-between gap-3 text-sm text-text-muted">
          <p>{String(payload.source_label ?? "Source")}</p>
          {evidencePart >= 0 && !locked && (
            <p className="shrink-0" data-testid="quiz-v2-passage-cite-hint">
              Click a sentence to cite it
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2 text-lg leading-7 text-text">
          {sentences.map((sentence, i) => {
            const chosen = isIndex(chosenSentence) && chosenSentence === i;
            // Final marking: the student's pick green when it is the cited
            // sentence and coral when it is not, and the cited sentence
            // underlined green where they missed it.
            const mark = !result
              ? null
              : chosen
                ? keySentence === null || keySentence === i
                  ? "right"
                  : "wrong"
                : keySentence === i
                  ? "key"
                  : null;
            const look = cn(
              "rounded-xs px-1 text-left",
              mark !== null && "underline decoration-2 underline-offset-4",
              mark === "wrong" && "decoration-state-struggle",
              (mark === "right" || mark === "key") && "decoration-positive",
              chosen && !result && "bg-accent/20 underline decoration-accent decoration-2 underline-offset-4",
              chosen && result && "bg-bg-subtle",
            );
            return (
              <React.Fragment key={i}>
                {starts.has(i) && i > 0 && <span className="h-2" />}
                {evidencePart >= 0 && !locked ? (
                  // Not a `Button`: it is a sentence of the source that can
                  // be cited, and has to keep reading as prose.
                  <button
                    type="button"
                    onClick={() => onDraft(setPart(draft, evidencePart, i))}
                    aria-pressed={chosen}
                    className={cn(look, !chosen && "hover:bg-bg-subtle")}
                    data-testid={`quiz-v2-sentence-${i}`}
                  >
                    {sentence}
                  </button>
                ) : (
                  <span
                    className={look}
                    data-testid={`quiz-v2-sentence-${i}`}
                    data-chosen={chosen ? "true" : undefined}
                    data-mark={mark ?? undefined}
                  >
                    {sentence}
                  </span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
      <div className="flex max-h-80 flex-col gap-3 overflow-y-auto">
        {parts.map((part, index) => (
          <div key={index} className="flex flex-col gap-2.5">
            <PartHeader label={partLabel(index)} prompt={part.prompt} />
            {part.kind === "choice" ? (
              <ChoiceGroup
                options={part.options}
                picked={isIndex(answers[String(index)]) ? [answers[String(index)] as number] : []}
                onPick={(pick) => onDraft(setPart(draft, index, pick))}
                locked={locked}
                answerKey={partKey(result, index)}
                label={partSpoken(index, part.prompt)}
                testid={`quiz-v2-passage-part-${index}`}
                columns={1}
                gap={12}
              />
            ) : (
              <p className="text-xs text-text-muted" data-testid={`quiz-v2-evidence-${index}`}>
                {isIndex(answers[String(index)])
                  ? locked
                    ? "Sentence selected."
                    : "Sentence selected. Click another to change it."
                  : "Click the sentence in the source that shows this."}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function passageAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  return partsAnswered(draft, asArray(payload.parts).length);
}

// ── design (§4.7) ──────────────────────────────────────────────────────────

interface Role {
  key: string;
  prompt: string;
  options: string[];
}

function rolesOf(payload: Record<string, unknown>): Role[] {
  return asArray(payload.roles).map((r) => {
    const row = asRecord(r);
    return {
      key: String(row.key ?? ""),
      prompt: String(row.prompt ?? ""),
      options: asArray(row.options).map((o) => String(o ?? "")),
    };
  });
}

export function DesignQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const roles = rolesOf(payload);
  const chosen = asRecord(draft?.roles);
  const keys = asRecord(result?.key?.roles);

  return (
    <div className="flex flex-col gap-4" data-testid="quiz-v2-design">
      <StemBox text={String(payload.stem ?? "")} />
      {roles.map((role) => (
        <div key={role.key} className="flex flex-col gap-2.5">
          <PartHeader prompt={role.prompt} />
          <ChoiceGroup
            options={role.options}
            picked={isIndex(chosen[role.key]) ? [chosen[role.key] as number] : []}
            onPick={(index) => onDraft({ roles: { ...chosen, [role.key]: index } })}
            locked={locked}
            answerKey={isIndex(keys[role.key]) ? [keys[role.key] as number] : null}
            label={role.prompt || role.key}
            testid={`quiz-v2-role-${role.key}`}
            gap={12}
            // The frame sets a role's three choices side by side.
            columns={role.options.length === 3 ? 3 : "auto"}
          />
        </div>
      ))}
    </div>
  );
}

export function designAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const roles = rolesOf(payload);
  if (roles.length === 0) return false;
  const chosen = asRecord(draft?.roles);
  return roles.every((role) => isIndex(chosen[role.key]));
}

// ── scenario (§4.8) ────────────────────────────────────────────────────────

export function ScenarioQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const text = typeof draft?.text === "string" ? draft.text : "";
  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-scenario">
      <StemBox text={String(payload.stem ?? "")} />
      {payload.prompt ? <p className="text-base text-text">{String(payload.prompt)}</p> : null}
      <WrittenBox
        value={text}
        // `dictated` rides along untouched: the dictation control owns it,
        // and typing after dictating must not quietly clear it — §13 counts
        // dictated answers, and a wrong count is worse than none.
        onChange={(next) => onDraft({ ...asRecord(draft), text: next })}
        locked={locked}
        label="Your answer"
        testid="quiz-v2-scenario"
        rows={5}
        minWords={SCENARIO_MIN_WORDS}
        mark={markOf(result)}
      />
      <ModelAnswer result={result} testid="quiz-v2-scenario-model" />
    </div>
  );
}

export function scenarioAnswered(draft: Draft): boolean {
  const text = typeof draft?.text === "string" ? draft.text : "";
  return wordCount(text) >= SCENARIO_MIN_WORDS;
}

// ── why (§4.9) ─────────────────────────────────────────────────────────────

export function WhyQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const options = asArray(payload.options).map((o) => String(o ?? ""));
  const reasons = asArray(payload.reasons).map((o) => String(o ?? ""));
  const answer = draft?.answer;
  const reason = draft?.reason;
  const keyAnswer = result?.key?.correct;
  const keyReason = result?.key?.reason;

  return (
    <div className="flex flex-col gap-4" data-testid="quiz-v2-why">
      <div className="flex flex-col gap-2">
        <p className="text-base font-bold text-accent">Your answer</p>
        <ChoiceGroup
          options={options}
          picked={isIndex(answer) ? [answer as number] : []}
          onPick={(index) => onDraft({ ...asRecord(draft), answer: index })}
          locked={locked}
          answerKey={isIndex(keyAnswer) ? [keyAnswer as number] : null}
          label="Your answer"
          testid="quiz-v2-why-answer"
          gap={12}
        />
      </div>
      <div className="flex flex-col gap-2">
        {/* Both halves are marked (§4.9). "Because…" is the word the
            feedback uses too — "right answer, wrong reason" only reads as a
            sentence if the student picked something labelled a reason. */}
        <p className="text-base font-bold text-accent">Because…</p>
        <ChoiceGroup
          options={reasons}
          picked={isIndex(reason) ? [reason as number] : []}
          onPick={(index) => onDraft({ ...asRecord(draft), reason: index })}
          locked={locked}
          answerKey={isIndex(keyReason) ? [keyReason as number] : null}
          label="Because"
          testid="quiz-v2-why-reason"
          gap={12}
        />
      </div>
    </div>
  );
}

export function whyAnswered(draft: Draft): boolean {
  // Both. §4.9 scores answer-right-reason-wrong at 0.5, so a student who
  // submits with no reason throws away half the mark for nothing.
  return isIndex(draft?.answer) && isIndex(draft?.reason);
}

// ── case (§4.10) ───────────────────────────────────────────────────────────

interface CasePart {
  prompt: string;
  options: string[];
  written: boolean;
}

function caseParts(payload: Record<string, unknown>): CasePart[] {
  return asArray(payload.parts).map((p) => {
    const row = asRecord(p);
    const options = asArray(row.options).map((o) => String(o ?? ""));
    return {
      prompt: String(row.prompt ?? ""),
      options,
      written: row.written === true || options.length === 0,
    };
  });
}

export function CaseQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const parts = caseParts(payload);
  const answers = asRecord(draft?.parts);

  return (
    <div className="flex flex-col gap-4" data-testid="quiz-v2-case">
      <StemBox text={String(payload.stem ?? "")} />
      {parts.map((part, index) => (
        <div key={index} className="flex flex-col gap-2.5">
          <PartHeader label={partLabel(index)} prompt={part.prompt} />
          {part.written ? (
            <WrittenBox
              value={typeof answers[String(index)] === "string" ? (answers[String(index)] as string) : ""}
              onChange={(value) => onDraft(setPart(draft, index, clipChars(value)))}
              locked={locked}
              label={partSpoken(index, part.prompt)}
              testid={`quiz-v2-case-part-${index}`}
              counter={false}
            />
          ) : (
            <ChoiceGroup
              options={part.options}
              picked={isIndex(answers[String(index)]) ? [answers[String(index)] as number] : []}
              onPick={(pick) => onDraft(setPart(draft, index, pick))}
              locked={locked}
              answerKey={partKey(result, index)}
              label={partSpoken(index, part.prompt)}
              testid={`quiz-v2-case-part-${index}`}
              gap={12}
            />
          )}
        </div>
      ))}
    </div>
  );
}

export function caseAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  return partsAnswered(draft, asArray(payload.parts).length);
}
