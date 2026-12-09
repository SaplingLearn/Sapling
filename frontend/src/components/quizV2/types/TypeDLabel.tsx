"use client";

/**
 * Label (spec §4.16).
 *
 * The places to label are numbered pins on the figure, and beside the figure
 * (under it on a phone) is one numbered slot per pin. A label is placed by
 * dragging it onto a slot or a pin, or by choosing it and then choosing the
 * slot (A135's second path); both go through `place`.
 *
 * The labels are written in the slots, not on the figure. The figure is
 * drawn in its own units and scales with the card, so a label written
 * inside it shrinks with it: at a phone's width it was 7px type in a 22px
 * target. A slot is ordinary text at an ordinary size at every width, and
 * the pin only has to carry a number.
 *
 * Three states, kept apart:
 * - **checking and try again** (`locked`, no `result`): every label and slot
 *   is locked and the answer stays as the student left it, with no tone or
 *   mark, because the key has not been revealed;
 * - **final** (`result`): a right slot is green with a check, a wrong one is
 *   coral with a cross, and the labels that belong in the wrong ones are
 *   listed by number.
 */

import React from "react";

import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import TEMPLATES from "@/lib/quizV2/diagramTemplates.json";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { AI_DRAWN_LABEL, GeneratedDiagram, parseDiagram } from "./GeneratedDiagram";
import { Held, Instruction, Note, Ordinal, PIECE_BOX, QuietBox, Reveal, RevealList, TypeRoot } from "./shared";
import {
  FILL_TONE,
  MarkSlot,
  STROKE_TONE,
  TONE,
  answerTone,
  isFinal,
  partMark,
  verdictOfMark,
  type Tone,
  type Verdict,
} from "./tone";
import { useDragDrop, type DragHandlers } from "./useDragDrop";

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
 * A curated template's frame.
 *
 * The artwork for the twenty templates is a design-handoff asset
 * (`frontend/src/components/quizV2/diagrams/`, §4.16 step 1) and is not in
 * the repo yet. Until it is, the pins are drawn from the shared JSON — the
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
      {children}
    </svg>
  );
}

/** A pin's radius, in the figure's own units. */
const PIN_R = 13;

/** A pin's disc and number by the slot's tone: the verdict's own fill once
 *  it is marked. */
function pinLook(tone: Tone): { disc: string; ink: string } {
  if (tone === "plain") return { disc: "fill-bg-panel stroke-border-strong", ink: "fill-text" };
  if (tone === "sel") return { disc: "fill-accent-soft stroke-accent", ink: "fill-text" };
  return { disc: cn(FILL_TONE[tone], STROKE_TONE[tone]), ink: "fill-text-on-fill" };
}

interface SlotView {
  id: string;
  x: number;
  y: number;
  /** The label placed here, or -1. */
  chip: number;
  verdict: Verdict | null;
}

const toneOf = (slot: SlotView): Tone => slot.verdict ?? (slot.chip >= 0 ? "sel" : "plain");

/** The numbered pins, drawn over the figure. Each takes a drop and a click,
 *  as its slot does; the slot is what the keyboard reaches. */
function Pins({
  slots,
  drag,
  onPick,
}: {
  slots: SlotView[];
  drag: DragHandlers;
  onPick: (slot: SlotView) => void;
}) {
  return (
    <>
      {slots.map((slot, n) => {
        const look = pinLook(toneOf(slot));
        return (
          <g
            key={slot.id}
            transform={`translate(${slot.x} ${slot.y})`}
            {...drag.target(slot.id)}
            onClick={() => onPick(slot)}
            className="cursor-pointer"
            data-testid={`quiz-v2-pin-${slot.id}`}
          >
            <circle r={PIN_R} strokeWidth={1.5} className={look.disc} />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              className={cn("text-md font-semibold select-none", look.ink)}
            >
              {n + 1}
            </text>
          </g>
        );
      })}
    </>
  );
}

/** What a slot says of itself to a screen reader. */
function slotLabel(n: number, label: string | null, verdict: Verdict | null): string {
  if (label === null) return `Place ${n}: empty. Select to put the held label here.`;
  if (verdict === null) return `Place ${n}: ${label}. Select to remove.`;
  return `Place ${n}: ${label}. ${verdict === "right" ? "Correct." : "Incorrect."}`;
}

export function LabelQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const diagram = asRecord(payload.diagram);
  const chips = asArray(payload.chips).map((c) => String(c ?? ""));
  const placed = asRecord(draft?.slots);
  const final = isFinal(result);
  const keySlots = asRecord(result?.key?.slots);
  const [held, setHeld] = React.useState<number | null>(null);

  /** Right, wrong or undecided for one slot. The grader's own part for the
   *  slot first, then the key, then the outcome: a slot is never marked from
   *  anything the student alone controls. */
  const verdictOf = (slotId: string): Verdict | null => {
    if (!final) return null;
    const marked = verdictOfMark(partMark(result?.parts, slotId));
    if (marked) return marked;
    if (result?.outcome === "correct") return "right";
    const expected = keySlots[slotId];
    return isIndex(expected) ? (placed[slotId] === expected ? "right" : "wrong") : null;
  };

  const slots: SlotView[] = asArray(payload.slots).map((s) => {
    const row = asRecord(s);
    const id = String(row.id ?? "");
    return {
      id,
      x: Number(row.x) || 0,
      y: Number(row.y) || 0,
      chip: isIndex(placed[id]) ? (placed[id] as number) : -1,
      verdict: verdictOf(id),
    };
  });

  const drag = useDragDrop((source, target) => {
    if (locked) return;
    onDraft({ slots: { ...placed, [String(target)]: source } });
    setHeld(null);
  }, !locked);

  /** A slot or its pin, chosen: an empty one takes the held label, a filled
   *  one gives its label back. */
  const pick = (slot: SlotView) => {
    if (locked) return;
    if (slot.chip >= 0) {
      const next = { ...placed };
      delete next[slot.id];
      onDraft({ slots: next });
      return;
    }
    if (held === null) return;
    onDraft({ slots: { ...placed, [slot.id]: held } });
    setHeld(null);
  };

  const generated = diagram.kind === "generated" ? parseDiagram(diagram.spec) : null;
  const template = diagram.kind === "template" ? templateById(String(diagram.id ?? "")) : undefined;
  const pins = <Pins slots={slots} drag={drag} onPick={pick} />;

  const missed = slots.flatMap((slot, n) => {
    const expected = keySlots[slot.id];
    return slot.verdict === "wrong" && isIndex(expected)
      ? [{ id: slot.id, n: n + 1, label: chips[expected as number] }]
      : [];
  });

  return (
    <TypeRoot testid="quiz-v2-label" locked={locked} final={final}>
      {/* Dragging works, and so does choosing: a student who cannot drag is
          told what else to do. */}
      <Instruction testid="quiz-v2-label-how">
        Select a label, then the numbered place it belongs. You can also drag it there.
        <Held>{held === null || locked ? "" : ` Holding “${chips[held]}”. Now select its number.`}</Held>
      </Instruction>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Labels">
        {chips.map((chip, index) => {
          const used = Object.values(placed).includes(index);
          return (
            // A spent label stays in the bank with the button's own disabled
            // look rather than disappearing: the student can still see what
            // they have placed, and nothing below moves.
            <Button
              key={index}
              {...drag.source(index)}
              draggable={!locked && !used}
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked || used}
              aria-pressed={held === index}
              className={cn("min-h-10 text-left", held === index && answerTone("sel"))}
              data-testid={`quiz-v2-chip-${index}`}
            >
              {chip}
            </Button>
          );
        })}
      </div>
      <div className="@container w-full">
        <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2">
          {generated || template ? (
            <QuietBox>
              {generated ? (
                <GeneratedDiagram spec={generated}>{pins}</GeneratedDiagram>
              ) : (
                template && <TemplateFrame template={template}>{pins}</TemplateFrame>
              )}
            </QuietBox>
          ) : (
            <Note testid="quiz-v2-diagram-missing">
              This diagram could not be drawn. You can report the question from the feedback card.
            </Note>
          )}
          <ol className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Places to label">
            {slots.map((slot, n) => {
              const label = slot.chip >= 0 ? (chips[slot.chip] ?? "") : null;
              const tone = toneOf(slot);
              return (
                <li key={slot.id} className="flex items-center gap-3">
                  <Ordinal n={n + 1} />
                  <button
                    type="button"
                    {...drag.target(slot.id)}
                    onClick={() => pick(slot)}
                    disabled={locked}
                    aria-label={slotLabel(n + 1, label, slot.verdict)}
                    data-state={slot.verdict ?? (label === null ? "empty" : "placed")}
                    className={cn(
                      // Not a `Button`: it is a place for an answer, and
                      // locked it keeps its ink like any other answer.
                      PIECE_BOX,
                      "min-h-10 flex-1 gap-2 text-left",
                      label === null
                        ? "border-dashed border-border-strong bg-bg-panel text-text-muted"
                        : cn(TONE[tone], "text-text"),
                      drag.over === slot.id && "border-accent bg-accent-soft",
                      locked ? "cursor-default" : "cursor-pointer",
                    )}
                    data-testid={`quiz-v2-slot-${slot.id}`}
                  >
                    <span className="min-w-0 flex-1">{label ?? "Place a label"}</span>
                    <MarkSlot verdict={slot.verdict} />
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      {/* §4.16: a student should always know which diagrams came from their
          course and which came from us. */}
      {generated && <Note testid="quiz-v2-ai-drawn">{AI_DRAWN_LABEL}</Note>}
      {missed.length > 0 && (
        <Reveal label="Correct labels" testid="quiz-v2-label-answer">
          <RevealList>
            {missed.map((row) => (
              <li key={row.id}>
                {row.n}. {row.label}
              </li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function labelAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const slots = asArray(payload.slots);
  if (slots.length === 0) return false;
  const placed = asRecord(draft?.slots);
  return slots.every((s) => isIndex(placed[String(asRecord(s).id ?? "")]));
}
