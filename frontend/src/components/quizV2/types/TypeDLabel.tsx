"use client";

/**
 * Label (spec §4.16; `Quiz Simulation.dc.html`'s `isDiagram` block, which the
 * simulator calls `diagram`).
 *
 * The bank sits ABOVE the figure, as the frame draws it. A label is placed by
 * dragging it onto a slot, or by choosing it and then choosing the slot
 * (A135's second path); both go through `place`.
 *
 * Three states, kept apart:
 * - **checking and try again** (`locked`, no `result`): every chip and slot is
 *   locked and the answer stays as the student left it, with no tone, mark or
 *   expected label, because the key has not been revealed;
 * - **final** (`result`): a right slot is green with a check, a wrong one is
 *   coral with a cross and shows the label that belongs there, in place.
 */

import React from "react";

import { cn } from "@/lib/cn";
import TEMPLATES from "@/lib/quizV2/diagramTemplates.json";

import { VerdictBadge, quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { AI_DRAWN_LABEL, GeneratedDiagram, parseDiagram } from "./GeneratedDiagram";
import { TONE, TONE_FLAT, type Tone, isFinal } from "./TypeDTone";
import { useDragDrop } from "./useDragDrop";

interface TemplateDef {
  id: string;
  name: string;
  parts: string[];
  slots: { id: string; x: number; y: number }[];
  viewbox: number[];
}

const TEMPLATE_BY_ID: Record<string, TemplateDef> = Object.fromEntries(
  (TEMPLATES as TemplateDef[]).map((t) => [t.id, t]),
);

export function templateById(id: string): TemplateDef | undefined {
  return TEMPLATE_BY_ID[id];
}

/**
 * A curated template's frame and slots.
 *
 * The artwork for the twenty templates is a design-handoff asset
 * (`frontend/src/components/quizV2/diagrams/`, §4.16 step 1) and is not in
 * the repo yet. Until it is, the slots are drawn from the shared JSON — the
 * same coordinates the backend keys the answer on — so the question is
 * fully answerable, and the drawing drops in behind them without this
 * component changing.
 */
function TemplateFrame({
  template,
  children,
}: {
  template: TemplateDef;
  children?: React.ReactNode;
}) {
  const [w, h] = template.viewbox;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-auto w-full"
      role="img"
      aria-label={template.name}
      data-testid={`quiz-v2-template-${template.id}`}
    >
      {/* rx 16: the figure panel's radius (the frame's figure is a 16px
          panel on the page ground, no outline). */}
      <rect x={0} y={0} width={w} height={h} rx={16} className="fill-bg-subtle" />
      {children}
    </svg>
  );
}

/** The slot box in diagram units. About 156x45px once the figure is drawn at
 *  its 600px cap, against the frame's 196x44: the templates put slots as
 *  little as 80 units apart, and a full-width box would sit on its
 *  neighbour. */
const SLOT_W = 104;
const SLOT_H = 30;

export function LabelQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const diagram = asRecord(payload.diagram);
  const chips = asArray(payload.chips).map((c) => String(c ?? ""));
  const slots = asArray(payload.slots).map((s) => {
    const row = asRecord(s);
    return { id: String(row.id ?? ""), x: Number(row.x) || 0, y: Number(row.y) || 0 };
  });
  const placed = asRecord(draft?.slots);
  const final = isFinal(result);
  const keySlots = asRecord(result?.key?.slots);
  const parts = result?.parts ?? null;
  const [held, setHeld] = React.useState<number | null>(null);

  const place = (slotId: string) => {
    if (locked || held === null) return;
    onDraft({ slots: { ...placed, [slotId]: held } });
    setHeld(null);
  };

  const drag = useDragDrop((source, target) => {
    if (locked) return;
    onDraft({ slots: { ...placed, [String(target)]: source } });
    setHeld(null);
  }, !locked);

  const clear = (slotId: string) => {
    if (locked) return;
    const next = { ...placed };
    delete next[slotId];
    onDraft({ slots: next });
  };

  const generated = diagram.kind === "generated" ? parseDiagram(diagram.spec) : null;
  const template = diagram.kind === "template" ? templateById(String(diagram.id ?? "")) : undefined;

  /** Right, wrong or undecided for one slot. The grader's own part for the
   *  slot first, then the key, then the outcome: a slot is never marked from
   *  anything the student alone controls. */
  const verdictOf = (slotId: string): boolean | null => {
    if (!final) return null;
    const part = parts?.[slotId];
    if (typeof part === "boolean") return part;
    if (result?.outcome === "correct") return true;
    const expected = keySlots[slotId];
    return isIndex(expected) ? placed[slotId] === expected : null;
  };

  const targets = slots.map((slot) => {
    const chipIndex = placed[slot.id];
    const verdict = verdictOf(slot.id);
    const expected = keySlots[slot.id];
    // The right label, in place of a wrong one (the frame's `answer[i]`).
    const shown =
      verdict === false && isIndex(expected)
        ? chips[expected as number]
        : isIndex(chipIndex)
          ? chips[chipIndex as number]
          : null;
    const tone: Tone | null = verdict === true ? "right" : verdict === false ? "wrong" : isIndex(chipIndex) ? "sel" : null;
    return (
      <g key={slot.id} transform={`translate(${slot.x} ${slot.y})`}>
        <foreignObject x={-SLOT_W / 2} y={-SLOT_H / 2} width={SLOT_W} height={SLOT_H}>
          <button
            type="button"
            {...drag.target(slot.id)}
            onClick={() => (isIndex(chipIndex) ? clear(slot.id) : place(slot.id))}
            disabled={locked}
            aria-label={
              final && shown !== null
                ? `${slot.id}: ${shown}. ${verdict === false ? "Incorrect, this is the right label." : "Correct."}`
                : isIndex(chipIndex)
                  ? `${slot.id}: ${chips[chipIndex as number] ?? ""}. Select to remove.`
                  : `${slot.id}: empty. Select to place the held label.`
            }
            data-state={verdict === true ? "right" : verdict === false ? "wrong" : isIndex(chipIndex) ? "placed" : "empty"}
            className={cn(
              // Flat: the slot sits inside an SVG foreignObject, which clips
              // a 4px solid shadow. The tone carries the state.
              "flex size-full items-center justify-center gap-1 rounded-quiz-key border-[1.5px] px-1.5 text-center text-[10px] leading-[1.1] font-semibold",
              tone
                ? cn(TONE_FLAT[tone], "text-text")
                : "border-dashed border-border-strong bg-bg-panel/70 text-text-muted",
            )}
            data-testid={`quiz-v2-slot-${slot.id}`}
          >
            <span className="line-clamp-2">{shown ?? "Place label"}</span>
            {verdict !== null && (
              <VerdictBadge verdict={verdict ? "correct" : "wrong"} size={14} />
            )}
          </button>
        </foreignObject>
      </g>
    );
  });

  return (
    <div
      className="flex flex-col gap-4"
      data-testid="quiz-v2-label"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <div className="flex flex-wrap items-center gap-2.5" role="group" aria-label="Labels">
        {chips.map((chip, index) => {
          const used = Object.values(placed).includes(index);
          return (
            <button
              key={index}
              type="button"
              {...drag.source(index)}
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked || used}
              aria-pressed={held === index}
              className={cn(
                "inline-flex h-10 items-center rounded-quiz-key border-[1.5px] px-4 text-[15px] font-semibold",
                q.raisedSm,
                held === index ? cn(TONE.sel, q.lifted) : TONE.plain,
                // A spent label fades rather than disappearing: the student
                // can still see what they have placed.
                used && "opacity-40",
              )}
              data-testid={`quiz-v2-chip-${index}`}
            >
              {chip}
            </button>
          );
        })}
      </div>
      {generated ? (
        <>
          <div className="mx-auto w-full max-w-[600px] rounded-lg bg-bg-subtle">
            <GeneratedDiagram spec={generated}>{targets}</GeneratedDiagram>
          </div>
          {/* §4.16: a student should always know which diagrams came from
              their course and which came from us. */}
          <p className="text-xs text-text-muted" data-testid="quiz-v2-ai-drawn">
            {AI_DRAWN_LABEL}
          </p>
        </>
      ) : template ? (
        <div className="mx-auto w-full max-w-[600px]">
          <TemplateFrame template={template}>{targets}</TemplateFrame>
        </div>
      ) : (
        <p className="text-md text-text-dim" data-testid="quiz-v2-diagram-missing">
          This diagram could not be drawn. You can report the question from the feedback card.
        </p>
      )}
      {/* The handoff says "Drag labels onto the diagram", and dragging
          works. Clicking is the path A135 needs, so this line names it too:
          a student who cannot drag must be told what else to do. Nothing to
          say once the answer is in. */}
      {!locked && (
        <p className="text-xs text-text-muted" data-testid="quiz-v2-label-how">
          {held === null
            ? "Drag a label onto the diagram, or choose a label then choose where it goes."
            : `Holding “${chips[held]}”. Choose where it goes.`}
        </p>
      )}
    </div>
  );
}

export function labelAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const slots = asArray(payload.slots);
  if (slots.length === 0) return false;
  const placed = asRecord(draft?.slots);
  return slots.every((s) => isIndex(placed[String(asRecord(s).id ?? "")]));
}
