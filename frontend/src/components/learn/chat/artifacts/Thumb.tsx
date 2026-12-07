"use client";
// An artifact in miniature (Chat.dc.html / Artifacts.dc.html `.x-th`): what a
// gallery tile, a chat message's artifact card and the home's "Recent
// artifacts" show above or beside the title. Drawn from the artifact's own
// data at 9px, a size the type scale lacks but the design sets.
import React from "react";
import { cn } from "@/lib/cn";
import { meterTier } from "../../tutor/TutorPages";
import { TIER_TONE } from "../ConceptTile";
import { tierFill } from "@/components/studyGuide/shared/tiers";
import { Icon } from "@/components/Icon";
import { KIND, isListTrack, type Artifact, type ArtifactKind } from "./model";
import { isTex, texToText } from "./tex";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

const ROW = "flex items-center gap-1.5 [&>b]:flex-1 [&>b]:truncate";
const HEAD = "line-clamp-2 pr-4 font-serif text-xs leading-[1.2] text-text @[9rem]:text-md @[9rem]:leading-[1.15]";
/** A miniature's tinted callout, in its kind's colour (`--th`, set on Thumb). */
const KEY = "rounded-xs border border-[color-mix(in_srgb,var(--th)_35%,var(--border))] bg-[color-mix(in_srgb,var(--th)_12%,var(--bg-panel))] px-1.5 py-1 text-text";

/** The tinted callout: its two lines clamped inside the padding, so no third peeks under them. */
function Key({ children }: { children: React.ReactNode }) {
  return <span className={KEY}><span className="line-clamp-2">{children}</span></span>;
}
/** One line of a worked example's working: a mono strip, cut at its end. */
const CODE = "truncate rounded-xs border border-border bg-bg-panel px-1.5 py-px font-code text-(length:--thumb-fs-sm) leading-[1.4] whitespace-pre text-text";

/** The miniature's body: a column of whole items, as many as fit. */
const FIT = "flex min-h-0 flex-1 flex-col flex-wrap content-start gap-x-6 gap-y-1.25 overflow-hidden [&>*]:w-full [&>*]:flex-none";

function Dot({ state }: { state: "done" | "current" | "todo" }) {
  return <i className={`progress-dots__dot progress-dots__dot--${state}`} />;
}

/** A 44×4 meter: how far along a concept is, in its tier's tone. */
function Meter({ score, ladder }: { score: number | null; ladder: boolean }) {
  const pct = Math.round(Math.max(0, Math.min(1, score ?? 0)) * 100);
  const tone = TIER_TONE[meterTier(score, ladder)] ?? "var(--state-neutral)";
  return (
    <u className="h-1 w-11 flex-none rounded-[--spacing(0.5)] no-underline"
      style={{ background: `linear-gradient(90deg, ${tone} ${pct}%, var(--bg-soft) ${pct}%)` }} />
  );
}

/** An option row: a lettered (or ✓/✕) box, then the text. */
function Opt({ mark, on, children }: { mark: string; on?: "yes" | "no"; children: React.ReactNode }) {
  return (
    <span className={cn("flex items-center gap-1.5 rounded-xs border border-border-strong bg-bg-panel px-1.25 py-0.5",
      on === "yes" && "border-positive", on === "no" && "border-err")}>
      <s className={cn("grid size-3 flex-none place-items-center rounded-[--spacing(0.75)] border border-border-strong font-sans text-(length:--thumb-fs-xs) font-semibold no-underline",
        on === "yes" && "border-positive bg-positive text-white", on === "no" && "border-err bg-err text-white")}>{mark}</s>
      <span className="truncate">{children}</span>
    </span>
  );
}

/** A cell's size and the gap a next pointer takes, in the drawing's own units. */
const CELL = 16;
const LINK = 10;

/** A track's cells as the viewer draws them (an array's shared walls, a list's
 *  nodes and arrows), at their own size when they fit and scaled down to the
 *  width when they don't, so eight bits stay eight. */
function Cells({ labels, on, nodes = false }: { labels: string[]; on: number; nodes?: boolean }) {
  const step = CELL + (nodes ? LINK : -1);
  const w = Math.max(1, labels.length * step - (nodes ? LINK : -1));
  return (
    <svg viewBox={`0 0 ${w} ${CELL}`} width="100%" height={CELL} preserveAspectRatio="xMinYMid meet" className="block flex-none overflow-visible" data-cells={labels.length}>
      {labels.map((l, i) => {
        const x = i * step;
        const lit = i === on;
        return (
          <g key={i}>
            {nodes && i > 0 && <path d={`M${x - LINK + 2} ${CELL / 2}h${LINK - 4}`} stroke="var(--text-muted)" strokeWidth="1" />}
            <rect x={x + 0.5} y={0.5} width={CELL - 1} height={CELL - 1} rx={nodes ? 3 : 0}
              fill={lit ? "color-mix(in srgb, var(--th) 16%, var(--bg-panel))" : "var(--bg-panel)"} stroke={lit ? "var(--th)" : "var(--border-strong)"} />
            <text x={x + CELL / 2} y={CELL / 2 + 3} textAnchor="middle" fontSize={l.length > 2 ? 5.5 : 8} fontWeight="600" fontFamily="var(--font-code)" fill="var(--text)">{l.slice(0, 4)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** A line of a worked example's math, plain: LaTeX as its symbols. */
const plainMath = (math: string) => (isTex(math) ? texToText(math) : math);

function PlanThumb({ a }: { a: Of<"plan"> | Of<"summary"> }) {
  return (
    <>
      {a.kind === "summary" && <span className={HEAD}>{a.title}</span>}
      {a.rows.slice(0, 3).map((r) => (
        <span key={r.id} className={ROW}>
          {a.kind === "plan" && <Dot state={r.state === "done" ? "done" : r.state === "now" ? "current" : "todo"} />}
          <b>{r.name}</b>
          <Meter score={r.score} ladder={a.ladder} />
        </span>
      ))}
    </>
  );
}

function body(a: Artifact): React.ReactNode {
  switch (a.kind) {
    case "plan":
    case "summary": return <PlanThumb a={a} />;
    case "notes": return <><span className={HEAD}>{a.title}</span><Key>{a.summary || a.body}</Key></>;
    case "example": return (
      <>
        <span className="flex items-center gap-1">
          {a.steps.slice(0, 6).map((_, i) => <Dot key={i} state={i === 0 ? "current" : "todo"} />)}
          <span>{a.steps.length} steps</span>
        </span>
        {a.steps.slice(0, 4).filter((s) => s.math).map((s, i) => <span key={i} className={CODE}>{plainMath(s.math)}</span>)}
      </>
    );
    case "trace": {
      const deepest = a.steps.reduce<Of<"trace">["steps"][number] | null>((d, s) => (!d || s.frames.length > d.frames.length ? s : d), null);
      return (deepest?.frames ?? []).slice(-3).reverse().map((f, i) => (
        <span key={i} className={cn("flex items-center justify-between rounded-xs border border-border-strong bg-bg-panel px-1.5 py-0.75", f.state === "running" && "border-(--th)")}>
          <code className="min-w-0 truncate font-code text-(length:--thumb-fs-sm) text-text">{f.call}</code>
          <em className="flex-none pl-1 text-text-muted not-italic">{f.state === "returned" ? `returns ${f.value ?? ""}`.trim() : f.state}</em>
        </span>
      ));
    }
    case "diagram": return (
      <>
        {a.tracks.slice(0, 2).map((t, k) => {
          const s = t.steps[t.steps.length - 1];
          return <Cells key={`${k}:${t.label}`} labels={(s?.cells ?? []).map((c) => c.label)} on={(s?.cells ?? []).findIndex((c) => c.on)} nodes={isListTrack(t.label)} />;
        })}
        <span className="line-clamp-2">{a.tracks.map((t) => t.label).join(" vs. ")}</span>
      </>
    );
    case "flashcards": return (
      <span className="flex justify-center">
        <span className="flex w-[74%] flex-col items-center gap-1 rounded-sm border border-(--th) border-t-[length:--spacing(0.75)] bg-bg-panel px-2 py-1.5 text-center text-2xs shadow-[--spacing(1.25)_--spacing(1.25)_0_--spacing(-0.25)_var(--bg-panel),--spacing(1.25)_--spacing(1.25)_0_0_var(--th)]">
          <em className="text-text-muted not-italic">Question</em>
          <b className="line-clamp-2 font-semibold text-text">{a.cards[0]?.front}</b>
        </span>
      </span>
    );
    case "practice": return a.attempts.length === 0 ? (
      // nothing run yet: an unanswered question, in the set's colour
      <>
        <b className="truncate font-semibold text-text">{a.title}</b>
        {["A", "B", "C"].map((m) => <Opt key={m} mark={m}>&nbsp;</Opt>)}
      </>
    ) : (
      <>
        <b className="truncate font-semibold text-text">{a.attempts[0]?.concept_name}</b>
        {/* each try's score as itself: the quiz has no pass mark to tick or cross it by */}
        {a.attempts.slice(0, 3).map((t, i) => (
          <Opt key={t.quiz_id} mark={"ABC"[i]}>{t.score != null && t.total ? `${t.score} of ${t.total} right` : t.concept_name}</Opt>
        ))}
      </>
    );
    case "mistakes": {
      const m = a.items[0];
      return m ? <><b className="line-clamp-2 font-semibold text-text">{m.question}</b><Opt mark="✕" on="no">{m.yours}</Opt><Opt mark="✓" on="yes">{m.right}</Opt></> : null;
    }
    case "sheet": return (
      <>
        <span className={HEAD}>{a.title}</span>
        {a.takeaways[0] && <Key>{a.takeaways[0]}</Key>}
        {a.rows.slice(0, 2).map((r) => <span key={r.label} className={ROW}><b className="font-semibold text-text">{r.label}</b><em className="text-text-muted not-italic">{r.cells.join(" · ")}</em></span>)}
      </>
    );
    case "guide": return (
      <>
        <span className={HEAD}>{a.title}</span>
        <span className="flex gap-0.5">
          {a.card.bars.map((b, i) => <i key={i} className="h-1.25 rounded-[--spacing(0.5)]" style={{ flex: Math.max(b.weight, 1), background: tierFill(b.tier) }} />)}
        </span>
        {a.card.bars.slice(0, 3).map((b, i) => <span key={i} className={ROW}><b className="font-semibold text-text">{String(i + 1).padStart(2, "0")}</b><em className="truncate text-text-muted not-italic">{b.title}</em></span>)}
      </>
    );
    // A map's mark, not its data: the artifact carries no nodes, so the
    // miniature draws a graph in the kind's colour, never in mastery colours
    // (which would read as the student's levels).
    case "map": return (
      <svg viewBox="0 0 160 80" width="100%" height="100%" fill="none" data-thumb-map="">
        <path d="M24 22 60 52 104 50 138 22M60 52 52 74M92 22 60 52" stroke="var(--border-strong)" strokeWidth="1.5" />
        <g fill="var(--th)">
          <circle cx="24" cy="22" r="7" /><circle cx="60" cy="52" r="7" /><circle cx="104" cy="50" r="5" />
          <circle cx="138" cy="22" r="7" /><circle cx="92" cy="22" r="6" /><circle cx="52" cy="74" r="4" />
        </g>
      </svg>
    );
    case "material": return <><span className={HEAD}>{a.category ?? "Course file"}</span><span className="line-clamp-3">{a.title}</span></>;
  }
}

/** Each kind's colour in a miniature (owner, 2026-12-01: previews told apart
 *  at a glance), from the palette's named hues (tokens.css `--c-*`). */
export const HUE: Record<ArtifactKind, string> = {
  plan: "var(--c-sage)",
  summary: "var(--c-teal)",
  map: "var(--c-plum)",
  material: "var(--c-brown)",
  flashcards: "var(--c-rust)",
  notes: "var(--c-sky)",
  guide: "var(--c-magenta)",
  practice: "var(--c-amber)",
  mistakes: "var(--c-crimson)",
  example: "var(--c-rose)",
  trace: "var(--c-teal)",
  diagram: "var(--c-sky)",
  sheet: "var(--c-plum)",
};

/** The miniature; `className` sizes it (a tile's is full width, a card's 148×88).
 *  Washed in its kind's colour, with a stripe along the top and the kind's icon. */
export function Thumb({ a, className }: { a: Artifact; className?: string }) {
  return (
    <span aria-hidden="true" data-kind={a.kind} style={{ "--th": HUE[a.kind] } as React.CSSProperties}
      className={cn(
        "@container relative flex h-28 min-w-0 flex-col overflow-hidden rounded-md border px-3 py-2.5 text-left font-sans text-(length:--thumb-fs) leading-[1.35] text-text-dim",
        "border-[color-mix(in_srgb,var(--th)_30%,var(--border))] bg-[color-mix(in_srgb,var(--th)_8%,var(--bg-subtle))]",
        "before:absolute before:inset-x-0 before:top-0 before:h-0.75 before:bg-(--th) before:content-['']",
        "[--progress-dot-todo:5px] [--progress-dot:6px] [--thumb-fs:9px] [--thumb-fs-sm:8px] [--thumb-fs-xs:7px] [&_b]:font-semibold [&_b]:text-text",
        className,
      )}>
      <span className="absolute top-2 right-2 text-(--th) opacity-80"><Icon name={KIND[a.kind].icon} size={12} /></span>
      {/* Top-aligned. The miniature shows whole lines only: an item that does
          not fit below the last wraps to a second column, out of sight. */}
      <span data-thumb-body="" className={FIT}>{body(a)}</span>
    </span>
  );
}
