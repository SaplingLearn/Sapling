"use client";
// The Tutor's activity trail (docs/design/tutor-activity-trail.md): quiet rows
// above a tutor turn's text, one per thing it did — "Checked today's plan ·
// Recursion", "Read your course files · 3 passages ›", "Checked what you've
// mastered · 8 concepts ›", "Made a cheat sheet ›", "Thought for 4s ›" — and
// the live "Thinking…" row while it works and before its first word; a
// running thought shows its latest line beside the label, muted, on one line.
// No boxes or borders: a 14px icon, the label, a muted count. A row with
// something under it (the documents, the concepts and their mastery, the
// artifact, the reasoning) has a chevron and opens in place, indented under
// its label; a document or an artifact there opens beside the chat (`onOpen`),
// unless its section is hidden for the student (the course's files under
// `hide_library`, a guide under `hide_study`): then the line is a record only.
import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "../Icon";
import { cn } from "@/lib/cn";
import type { ArtifactKind } from "@/lib/artifactKinds";
import { useHiddenArtifactKinds } from "@/lib/useHiddenArtifactKinds";
import { useMotionPresets } from "@/lib/motion";
import { expandable, type TutorActivityItem, type TutorActivityKind, type TutorActivityRow } from "@/lib/tutorActivity";
import styles from "./ActivityTrail.module.css";

/** What a row's item opens beside the chat (a source or a concept is never opened). */
export type OpenableActivityItem =
  Exclude<TutorActivityItem, { kind: "source" | "concept" | "screenshot" }>;

export const THINKING_COPY = "Thinking…";

const KIND_ICON: Record<TutorActivityKind, string> = {
  plan: "art-plan",
  mistake: "art-bookmark",
  course: "book",
  passages: "art-doc",
  answer: "check",
  files: "search",
  image: "image",
  mastery: "art-check",
  artifact: "sparkle",
  thinking: "art-bulb",
};

const ITEM_ICON: Record<TutorActivityItem["kind"], string> = {
  material: "art-doc",
  screenshot: "image",
  source: "art-doc",
  concept: "art-check",
  artifact: "sparkle",
};

/** One row's line: 28px tall, small and muted (a check's label wears it too). */
export const TRAIL_LINE = "flex h-7 min-w-0 max-w-full items-center gap-2 font-sans text-sm text-text-muted";
const BUTTON_RESET = "cursor-pointer border-0 bg-transparent p-0 text-left transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/** The small mark that moves while the tutor works. */
function WorkingMark() {
  return <span aria-hidden className={cn("grid size-3.5 shrink-0 place-items-center", styles.mark)}><Icon name="sparkle" size={14} /></span>;
}

/** "Thinking…" while the tutor works and before its first word. */
export function ThinkingRow() {
  return (
    <div data-testid="tutor-thinking" role="status" className={TRAIL_LINE}>
      <WorkingMark />
      <span className="truncate">{THINKING_COPY}</span>
    </div>
  );
}

/** The artifact kind an openable item would open (a document is the course's files). */
const kindOf = (item: OpenableActivityItem): ArtifactKind =>
  (item.kind === "material" ? "material" : item.artifact_kind) as ArtifactKind;

function ItemLine({ item, onOpen }: { item: TutorActivityItem; onOpen?: (item: OpenableActivityItem) => void }) {
  const detail = "detail" in item && item.detail ? <span className="shrink-0">· {item.detail}</span> : null;
  const body = (
    <>
      <span aria-hidden className="grid shrink-0"><Icon name={ITEM_ICON[item.kind]} size={14} /></span>
      <span className="min-w-0 truncate">{item.name}</span>
      {detail}
    </>
  );
  const hidden = useHiddenArtifactKinds();
  // A screenshot opens nothing: it is already on the screen, in the student's own bubble.
  if (item.kind === "source" || item.kind === "concept" || item.kind === "screenshot"
      || !onOpen || hidden.has(kindOf(item))) return <li className={TRAIL_LINE}>{body}</li>;
  return (
    <li className="min-w-0">
      <button type="button" data-testid={`tutor-activity-item-${item.id}`} title={item.name} onClick={() => onOpen(item)}
        className={cn(TRAIL_LINE, BUTTON_RESET, "w-full hover:text-text")}>
        {body}
      </button>
    </li>
  );
}

function RowDetails({ row, onOpen }: { row: TutorActivityRow; onOpen?: (item: OpenableActivityItem) => void }) {
  return (
    <div className="pl-5.5" data-testid={`tutor-activity-details-${row.id}`}>
      {row.text ? <p className="m-0 whitespace-pre-wrap py-1 text-sm leading-[1.6] text-text-muted">{row.text}</p> : null}
      {row.items.length > 0 && (
        <ul className="m-0 flex list-none flex-col p-0">
          {row.items.map((item, i) => <ItemLine key={"id" in item ? item.id : `${item.kind}-${i}`} item={item} onOpen={onOpen} />)}
        </ul>
      )}
    </div>
  );
}

function ActivityRow({ row, onOpen }: { row: TutorActivityRow; onOpen?: (item: OpenableActivityItem) => void }) {
  const [open, setOpen] = useState(false);
  const m = useMotionPresets();
  const opens = expandable(row);
  const line = (
    <>
      {row.status === "running" ? <WorkingMark /> : (
        <span aria-hidden className="grid size-3.5 shrink-0 place-items-center"><Icon name={KIND_ICON[row.kind]} size={14} /></span>
      )}
      <span className={cn("truncate", row.latest ? "shrink-0" : "min-w-0")}>{row.label}</span>
      {row.detail && <span className="shrink-0">· {row.detail}</span>}
      {row.latest && <span data-testid="tutor-activity-latest" className="min-w-0 truncate text-text-dim">{row.latest}</span>}
      {opens && (
        <span aria-hidden className={cn("grid shrink-0 transition-transform duration-[var(--dur-fast)]", open && "rotate-90")}>
          <Icon name="chev" size={12} />
        </span>
      )}
    </>
  );
  return (
    <div data-testid={`tutor-activity-row-${row.id}`} data-status={row.status} data-kind={row.kind} className="min-w-0">
      {opens ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(TRAIL_LINE, BUTTON_RESET, "hover:text-text")}>
          {line}
        </button>
      ) : <div className={TRAIL_LINE}>{line}</div>}
      <AnimatePresence initial={false}>
        {open && <motion.div key="details" {...m.collapse}><RowDetails row={row} onOpen={onOpen} /></motion.div>}
      </AnimatePresence>
    </div>
  );
}

/** A tutor turn's trail, above its text. Nothing when the turn did nothing. */
export function ActivityTrail({ rows, onOpen }: {
  rows: readonly TutorActivityRow[];
  onOpen?: (item: OpenableActivityItem) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <div data-testid="tutor-activity" className="flex min-w-0 flex-col">
      {rows.map((row) => <ActivityRow key={row.id} row={row} onOpen={onOpen} />)}
    </div>
  );
}
