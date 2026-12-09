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
 * The multi-part types (`data`, `passage`, `case`) all answer into the same
 * shape — a record keyed by part — and draw a part the same way: its label,
 * what it asks, then its control (`Part`, `PartHeader`).
 */

import React from "react";

import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { Chart, parseChart } from "./Chart";
import {
  ChoiceGroup,
  InlineToggle,
  Instruction,
  Note,
  Part,
  PartHeader,
  PartLabel,
  QuietBox,
  Reveal,
  TypeRoot,
  partLabel,
  partSpoken,
  wordCount,
} from "./shared";
import { ModelAnswer, RubricList, StemBox, WrittenBox, clipChars, markOf } from "./TypeAText";
import { TEXT_TONE, VerdictMark, partVerdict, type Verdict } from "./tone";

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

/**
 * The right option for one part, once marked.
 *
 * `passage` and `case` key a choice part as `{correct: 2}`; `data` keys its
 * parts as bare indices.
 */
function partKey(result: TypeProps["result"], index: number): number[] | null {
  const entry = asArray(result?.key?.parts)[index];
  const correct = isIndex(entry) ? entry : asRecord(entry).correct;
  return isIndex(correct) ? [correct as number] : null;
}

function pickedOf(answers: Record<string, unknown>, index: number): number[] {
  const value = answers[String(index)];
  return isIndex(value) ? [value as number] : [];
}

// ── data (§4.5) ────────────────────────────────────────────────────────────

interface ChoicePart {
  prompt: string;
  options: string[];
}

function choiceParts(payload: Record<string, unknown>): ChoicePart[] {
  return asArray(payload.parts).map((p) => {
    const row = asRecord(p);
    return {
      prompt: String(row.prompt ?? ""),
      options: asArray(row.options).map((o) => String(o ?? "")),
    };
  });
}

/**
 * A `data` item is one choice about the chart, or several parts about it,
 * never both (`types/data.py`). The parts form answers into `parts`, the
 * single form into `selected`.
 */
export function DataQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const chart = parseChart(payload.chart);
  const options = asArray(payload.options).map((o) => String(o ?? ""));
  const parts = choiceParts(payload);
  const answers = asRecord(draft?.parts);
  const selected = draft?.selected;

  return (
    <TypeRoot testid="quiz-v2-data">
      {chart ? (
        <Chart chart={chart} />
      ) : (
        // A `data` item whose chart would not parse is still a question with
        // a prompt: saying so beats an empty frame the student cannot
        // interpret, and the report button is right there.
        <Note testid="quiz-v2-chart-missing">
          This chart could not be drawn. You can report the question from the feedback card.
        </Note>
      )}
      {parts.length > 0
        ? parts.map((part, index) => (
            <Part key={index}>
              <PartHeader label={partLabel(index)} prompt={part.prompt} />
              <ChoiceGroup
                options={part.options}
                picked={pickedOf(answers, index)}
                onPick={(pick) => onDraft(setPart(draft, index, pick))}
                locked={locked}
                answerKey={partKey(result, index)}
                label={partSpoken(index, part.prompt)}
                testid={`quiz-v2-data-part-${index}`}
              />
            </Part>
          ))
        : options.length > 0 && (
            <ChoiceGroup
              options={options}
              picked={isIndex(selected) ? [selected as number] : []}
              onPick={(index) => onDraft({ selected: index })}
              locked={locked}
              answerKey={isIndex(result?.key?.correct) ? [result?.key?.correct as number] : null}
              label="Choose one"
              testid="quiz-v2-data-options"
              // Under a chart, short options share a row where there is
              // room: three across, or pairs of an even count.
              columns={chart ? 3 : 1}
            />
          )}
    </TypeRoot>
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

/** The key of an evidence part: the sentence that says it, and any that
 *  also support it (half credit, §4.6). */
function evidenceKey(result: TypeProps["result"], index: number) {
  const entry = asRecord(asArray(result?.key?.parts)[index]);
  return {
    sentence: isIndex(entry.sentence) ? (entry.sentence as number) : null,
    alsoAccept: asArray(entry.also_accept).filter(isIndex) as number[],
  };
}

type SentenceMark = Verdict | "key" | null;

/** How one sentence is marked once the key is on screen: the student's pick
 *  by how good it was, and the sentence the key cites where they missed it. */
function sentenceMark(
  i: number,
  chosen: boolean,
  final: boolean,
  key: { sentence: number | null; alsoAccept: number[] },
): SentenceMark {
  if (!final) return null;
  if (!chosen) return key.sentence === i ? "key" : null;
  if (key.sentence === null || key.sentence === i) return "right";
  return key.alsoAccept.includes(i) ? "part" : "wrong";
}

const KEY_SENTENCE = "underline decoration-positive decoration-2 underline-offset-4";

/** The sentences as paragraphs of prose: `starts` are the indices that open
 *  a new paragraph. */
function paragraphsOf(count: number, starts: Set<number>): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < count; i += 1) {
    if (i === 0 || starts.has(i)) out.push([]);
    out[out.length - 1].push(i);
  }
  return out;
}

function PassageSource({
  payload,
  chosen,
  citable,
  final,
  evidence,
  onCite,
}: {
  payload: Record<string, unknown>;
  /** The sentence the student cited, if any. */
  chosen: number | null;
  /** Whether a sentence can be chosen right now. */
  citable: boolean;
  final: boolean;
  evidence: { sentence: number | null; alsoAccept: number[] };
  onCite: (sentence: number) => void;
}) {
  const sentences = asArray(payload.sentences).map((s) => String(s ?? ""));
  const starts = new Set(asArray(payload.paragraph_starts).map((n) => Number(n)));

  return (
    <QuietBox className="flex flex-col gap-2 @2xl:sticky @2xl:top-28">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <PartLabel>{String(payload.source_label ?? "Source")}</PartLabel>
        {citable && <Note testid="quiz-v2-passage-cite-hint">Select a sentence to cite it</Note>}
      </div>
      <div className="flex flex-col gap-3 text-base leading-7 text-text">
        {paragraphsOf(sentences.length, starts).map((paragraph) => (
          <p key={paragraph[0]} className="m-0">
            {paragraph.map((i) => {
              const picked = chosen === i;
              const mark = sentenceMark(i, picked, final, evidence);
              const look = cn(
                mark === "key" && KEY_SENTENCE,
                mark !== null && mark !== "key" && TEXT_TONE[mark],
                picked && !final && "bg-accent-soft underline decoration-accent decoration-2 underline-offset-4",
              );
              return (
                <React.Fragment key={i}>
                  {citable ? (
                    <InlineToggle
                      pressed={picked}
                      onToggle={() => onCite(i)}
                      className={cn(look, !picked && "hover:bg-bg-inset")}
                      testid={`quiz-v2-sentence-${i}`}
                    >
                      {sentences[i]}
                    </InlineToggle>
                  ) : (
                    <span
                      className={cn("rounded-xs px-1 py-0.5 box-decoration-clone", look)}
                      data-testid={`quiz-v2-sentence-${i}`}
                      data-chosen={picked ? "true" : undefined}
                      data-mark={mark ?? undefined}
                    >
                      {sentences[i]}
                      {mark !== null && mark !== "key" && (
                        <VerdictMark verdict={mark} small className="ml-1.5 align-middle" />
                      )}
                      {mark === "key" && <span className="sr-only"> (the sentence that shows it)</span>}
                    </span>
                  )}{" "}
                </React.Fragment>
              );
            })}
          </p>
        ))}
      </div>
    </QuietBox>
  );
}

/** An evidence part: answered in the source, so what is here is the state of
 *  that answer and, once marked, the sentence it should have been. */
function EvidencePart({
  index,
  chosen,
  locked,
  result,
  sentences,
}: {
  index: number;
  chosen: number | null;
  locked: boolean;
  result: TypeProps["result"];
  sentences: string[];
}) {
  const key = evidenceKey(result, index);
  const missed = result && key.sentence !== null && chosen !== key.sentence;
  return (
    <>
      <Instruction testid={`quiz-v2-evidence-${index}`}>
        {chosen === null
          ? "Select the sentence in the source that shows this."
          : `Sentence ${chosen + 1} selected.${locked ? "" : " Select another to change it."}`}
      </Instruction>
      {missed && (
        <Reveal testid={`quiz-v2-evidence-${index}-answer`}>{sentences[key.sentence as number]}</Reveal>
      )}
    </>
  );
}

export function PassageQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const sentences = asArray(payload.sentences).map((s) => String(s ?? ""));
  const parts = passageParts(payload);
  const answers = asRecord(draft?.parts);
  const evidencePart = parts.findIndex((p) => p.kind === "evidence");
  const cited = evidencePart >= 0 ? answers[String(evidencePart)] : undefined;
  const chosen = isIndex(cited) ? (cited as number) : null;

  return (
    <TypeRoot testid="quiz-v2-passage">
      {/* Side by side where the card is wide enough, the source staying in
          view while the parts scroll past it; stacked on a phone. The page
          scrolls, never a pane inside it. */}
      <div className="@container w-full">
        <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2">
          <PassageSource
            payload={payload}
            chosen={chosen}
            citable={evidencePart >= 0 && !locked}
            final={Boolean(result)}
            evidence={evidenceKey(result, evidencePart)}
            onCite={(sentence) => onDraft(setPart(draft, evidencePart, sentence))}
          />
          <div className="flex min-w-0 flex-col gap-4">
            {parts.map((part, index) => (
              <Part key={index}>
                <PartHeader label={partLabel(index)} prompt={part.prompt} />
                {part.kind === "choice" ? (
                  <ChoiceGroup
                    options={part.options}
                    picked={pickedOf(answers, index)}
                    onPick={(pick) => onDraft(setPart(draft, index, pick))}
                    locked={locked}
                    answerKey={partKey(result, index)}
                    label={partSpoken(index, part.prompt)}
                    testid={`quiz-v2-passage-part-${index}`}
                    columns={1}
                  />
                ) : (
                  <EvidencePart
                    index={index}
                    chosen={index === evidencePart ? chosen : null}
                    locked={Boolean(locked)}
                    result={result}
                    sentences={sentences}
                  />
                )}
              </Part>
            ))}
          </div>
        </div>
      </div>
    </TypeRoot>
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
    <TypeRoot testid="quiz-v2-design">
      <StemBox text={String(payload.stem ?? "")} />
      {roles.map((role) => (
        <Part key={role.key}>
          <PartHeader prompt={role.prompt} />
          <ChoiceGroup
            options={role.options}
            picked={isIndex(chosen[role.key]) ? [chosen[role.key] as number] : []}
            onPick={(index) => onDraft({ roles: { ...chosen, [role.key]: index } })}
            locked={locked}
            answerKey={isIndex(keys[role.key]) ? [keys[role.key] as number] : null}
            label={role.prompt || role.key}
            testid={`quiz-v2-role-${role.key}`}
            // A role's three choices sit side by side when each is a word
            // or two; ones that are phrases stack (`acrossFor`).
            columns={role.options.length === 3 ? 3 : "auto"}
          />
        </Part>
      ))}
    </TypeRoot>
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
    <TypeRoot testid="quiz-v2-scenario">
      {/* The situation, then the box. What is asked about it is the card's
          own heading, and is not printed a second time here. */}
      <StemBox text={String(payload.stem ?? "")} />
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
      <RubricList result={result} testid="quiz-v2-scenario-rubric" />
      <ModelAnswer result={result} testid="quiz-v2-scenario-model" />
    </TypeRoot>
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
  const becauseId = React.useId();

  return (
    <TypeRoot testid="quiz-v2-why">
      {/* The first list answers the prompt above it and needs no heading of
          its own. */}
      <ChoiceGroup
        options={options}
        picked={isIndex(answer) ? [answer as number] : []}
        onPick={(index) => onDraft({ ...asRecord(draft), answer: index })}
        locked={locked}
        answerKey={isIndex(keyAnswer) ? [keyAnswer as number] : null}
        label="Your answer"
        testid="quiz-v2-why-answer"
      />
      <Part>
        {/* Both halves are marked (§4.9). "Because…" is the word the
            feedback uses too — "right answer, wrong reason" only reads as a
            sentence if the student picked something labelled a reason. */}
        <PartLabel id={becauseId}>Because…</PartLabel>
        <ChoiceGroup
          options={reasons}
          picked={isIndex(reason) ? [reason as number] : []}
          onPick={(index) => onDraft({ ...asRecord(draft), reason: index })}
          locked={locked}
          answerKey={isIndex(keyReason) ? [keyReason as number] : null}
          label="Because"
          labelledBy={becauseId}
          testid="quiz-v2-why-reason"
        />
      </Part>
    </TypeRoot>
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

/** A case's written part: the box, marked by the grader's own mark for the
 *  part, and the model answer where it was not right. */
function WrittenPart({
  index,
  prompt,
  value,
  onChange,
  locked,
  result,
}: {
  index: number;
  prompt: string;
  value: string;
  onChange: (value: string) => void;
  locked: boolean;
  result: TypeProps["result"];
}) {
  const mark = partVerdict(result, prompt, String(index));
  const model = asRecord(asArray(result?.key?.parts)[index]).model_answer;
  return (
    <>
      <WrittenBox
        value={value}
        onChange={(next) => onChange(clipChars(next))}
        locked={locked}
        label={partSpoken(index, prompt)}
        testid={`quiz-v2-case-part-${index}`}
        counter={false}
        mark={mark}
      />
      {result && mark !== "right" && typeof model === "string" && model.trim() !== "" && (
        <Reveal label="Model answer" testid={`quiz-v2-case-part-${index}-model`}>
          {model}
        </Reveal>
      )}
    </>
  );
}

export function CaseQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const parts = caseParts(payload);
  const answers = asRecord(draft?.parts);

  return (
    <TypeRoot testid="quiz-v2-case">
      <StemBox text={String(payload.stem ?? "")} />
      {parts.map((part, index) => (
        <Part key={index}>
          <PartHeader label={partLabel(index)} prompt={part.prompt} />
          {part.written ? (
            <WrittenPart
              index={index}
              prompt={part.prompt}
              value={typeof answers[String(index)] === "string" ? (answers[String(index)] as string) : ""}
              onChange={(value) => onDraft(setPart(draft, index, value))}
              locked={Boolean(locked)}
              result={result}
            />
          ) : (
            <ChoiceGroup
              options={part.options}
              picked={pickedOf(answers, index)}
              onPick={(pick) => onDraft(setPart(draft, index, pick))}
              locked={locked}
              answerKey={partKey(result, index)}
              label={partSpoken(index, part.prompt)}
              testid={`quiz-v2-case-part-${index}`}
            />
          )}
        </Part>
      ))}
    </TypeRoot>
  );
}

export function caseAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  return partsAnswered(draft, asArray(payload.parts).length);
}
