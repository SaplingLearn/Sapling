"use client";
// The session's own artifacts: the plan, the summary, the map, a material.
import React from "react";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { ConceptTile } from "../ConceptTile";
import { Block, Body, Callout, Counter } from "./Block";
import { KIND, type Artifact, type ConceptRow } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

const TAG: Record<ConceptRow["state"], string> = { done: "Done", now: "Now", next: "Next" };

/** The plan's concepts, segment per concept, as the Flashcards deck marks progress. */
function Segments({ rows }: { rows: ConceptRow[] }) {
  return (
    <span className="flex gap-[3px]" aria-hidden="true">
      {rows.map((r) => (
        <i key={r.id} className={r.state === "done" ? "h-1 max-w-11 flex-1 rounded-full bg-state-mastery" : r.state === "now" ? "h-1 max-w-11 flex-1 rounded-full bg-state-progress" : "h-1 max-w-11 flex-1 rounded-full bg-bg-soft"} />
      ))}
    </span>
  );
}

export function PlanView({ a, onConcept }: { a: Of<"plan">; onConcept?: (id: string) => void }) {
  const done = a.rows.filter((r) => r.state === "done").length;
  return (
    <Block tone={KIND.plan.tone} glyph={KIND.plan.glyph} label="Plan" title={a.goal ?? undefined} testId="artifact-plan"
      actions={<Counter>{done} of {a.rows.length} done</Counter>}>
      <Body>
        <Segments rows={a.rows} />
        <div className="flex flex-col gap-1.5">
          {a.rows.map((r) => (
            <ConceptTile key={r.id} name={r.name} score={r.score} ladder={a.ladder} tag={TAG[r.state]} current={r.state === "now"}
              onClick={onConcept ? () => onConcept(r.id) : undefined} testId={`artifact-plan-${r.id}`} />
          ))}
        </div>
      </Body>
    </Block>
  );
}

export function SummaryView({ a, word }: { a: Of<"summary">; word: (score: number | null) => string }) {
  const moved = a.rows.filter((r) => r.start != null && r.score != null && word(r.start) !== word(r.score));
  return (
    <Block tone={KIND.summary.tone} glyph={KIND.summary.glyph} label="Session summary" testId="artifact-summary">
      <Body>
        <p className="m-0 font-serif text-[19px] leading-[1.4] font-semibold">
          {moved.length > 0 ? `${moved.map((r) => r.name).join(", ")} moved up` : "Nothing changed level this session"}
        </p>
        <div className="flex flex-col gap-1.5">
          {a.rows.map((r) => (
            <ConceptTile key={r.id} name={r.name} score={r.score} ladder={a.ladder} current={moved.includes(r)}
              status={r.start != null && word(r.start) !== word(r.score) ? `${word(r.start)} → ${word(r.score)}` : word(r.score)} />
          ))}
        </div>
        {moved.length === 0 && <Callout label="Next time">Start with the concept you were on: the plan picks up where it left off.</Callout>}
      </Body>
    </Block>
  );
}

export function MapView({ map }: { map: React.ReactNode }) {
  return (
    <Block tone={KIND.map.tone} glyph={KIND.map.glyph} label="Concept map" title="Where today's concepts sit" testId="artifact-map">
      <Body className="items-center">{map}</Body>
    </Block>
  );
}

export function MaterialView({ a, onStart, libraryHref }: { a: Of<"material">; onStart?: () => void; libraryHref: string | null }) {
  return (
    <Block tone={KIND.material.tone} glyph={KIND.material.glyph} label="Material" title={a.title} testId="artifact-material"
      footer={libraryHref ? <a className="font-semibold text-brand-forest" href={libraryHref}>Open in Library</a> : undefined}>
      <Body>
        <span className="text-md text-text-dim">{a.category ?? "Course material"}. The tutor teaches from it when it is on topic.</span>
        {onStart && <div className="flex flex-wrap gap-2"><button type="button" className="btn btn--primary" onClick={onStart} data-testid="artifact-material-start">{LEARNING_COPY.learnConcept(a.title)}</button></div>}
      </Body>
    </Block>
  );
}
