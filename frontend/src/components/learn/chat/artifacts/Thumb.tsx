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
import { KIND, type Artifact, type ArtifactKind } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

const ROW = "flex items-center gap-1.5 [&>b]:flex-1 [&>b]:truncate";
const HEAD = "font-serif text-md leading-[1.15] text-text";
/** A miniature's tinted callout, in its kind's colour (`--th`, set on Thumb). */
const KEY = "rounded-xs border border-[color-mix(in_srgb,var(--th)_35%,var(--border))] bg-[color-mix(in_srgb,var(--th)_12%,var(--bg-panel))] px-1.5 py-1 line-clamp-2 text-text";
const CODE = "overflow-hidden rounded-xs border border-border bg-bg-panel px-1.5 py-1 font-code text-[8px] leading-[1.4] whitespace-pre text-text";
const BOX = "grid size-4 place-items-center border border-border-strong bg-bg-panel font-code text-[8px] font-semibold text-text";

function Dot({ state }: { state: "done" | "current" | "todo" }) {
  return <i className={`progress-dots__dot progress-dots__dot--${state}`} />;
}

/** A 44×4 meter: how far along a concept is, in its tier's tone. */
function Meter({ score, ladder }: { score: number | null; ladder: boolean }) {
  const pct = Math.round(Math.max(0, Math.min(1, score ?? 0)) * 100);
  const tone = TIER_TONE[meterTier(score, ladder)] ?? "var(--state-neutral)";
  return (
    <u className="h-1 w-11 flex-none rounded-[2px] no-underline"
      style={{ background: `linear-gradient(90deg, ${tone} ${pct}%, var(--bg-soft) ${pct}%)` }} />
  );
}

/** An option row: a lettered (or ✓/✕) box, then the text. */
function Opt({ mark, on, children }: { mark: string; on?: "yes" | "no"; children: React.ReactNode }) {
  return (
    <span className={cn("flex items-center gap-1.5 rounded-xs border border-border-strong bg-bg-panel px-[5px] py-0.5",
      on === "yes" && "border-positive", on === "no" && "border-err")}>
      <s className={cn("grid size-3 flex-none place-items-center rounded-[3px] border border-border-strong font-sans text-[7px] font-semibold no-underline",
        on === "yes" && "border-positive bg-positive text-white", on === "no" && "border-err bg-err text-white")}>{mark}</s>
      <span className="truncate">{children}</span>
    </span>
  );
}

function Cells({ labels, on, nodes = false }: { labels: string[]; on: number; nodes?: boolean }) {
  return (
    <span className="flex items-center">
      {labels.slice(0, 6).map((l, i) => (
        <React.Fragment key={i}>
          {nodes && i > 0 && <span className="w-2.5 text-center text-text-muted">→</span>}
          <s className={cn(BOX, "no-underline", nodes ? "rounded-[3px]" : "-mr-px", i === on && "relative border-(--th) bg-[color-mix(in_srgb,var(--th)_16%,var(--bg-panel))]")}>{l}</s>
        </React.Fragment>
      ))}
    </span>
  );
}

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
    case "notes": return <><span className={HEAD}>{a.title}</span><span className={KEY}>{a.summary || a.body}</span></>;
    case "example": return (
      <>
        <span className="flex items-center gap-1">
          {a.steps.slice(0, 6).map((_, i) => <Dot key={i} state={i === 0 ? "current" : "todo"} />)}
          <span>{a.steps.length} steps</span>
        </span>
        <span className={CODE}>{a.steps.slice(0, 4).map((s) => s.math).join("\n")}</span>
      </>
    );
    case "trace": {
      const deepest = a.steps.reduce<Of<"trace">["steps"][number] | null>((d, s) => (!d || s.frames.length > d.frames.length ? s : d), null);
      return (deepest?.frames ?? []).slice(-3).reverse().map((f, i) => (
        <span key={i} className={cn("flex items-center justify-between rounded-xs border border-border-strong bg-bg-panel px-1.5 py-[3px]", f.state === "running" && "border-(--th)")}>
          <code className="font-code text-[8px] text-text">{f.call}</code>
          <em className="text-text-muted not-italic">{f.state === "returned" ? `returns ${f.value ?? ""}`.trim() : f.state}</em>
        </span>
      ));
    }
    case "diagram": return (
      <>
        {a.tracks.slice(0, 2).map((t, k) => {
          const s = t.steps[t.steps.length - 1];
          return <Cells key={t.label} labels={(s?.cells ?? []).map((c) => c.label)} on={(s?.cells ?? []).findIndex((c) => c.on)} nodes={k > 0} />;
        })}
        <span>{a.tracks.map((t) => t.label).join(" vs. ")}</span>
      </>
    );
    case "flashcards": return (
      <span className="flex w-[74%] flex-col items-center gap-1.5 self-center rounded-sm border border-(--th) border-t-[3px] bg-bg-panel px-2 py-3 text-center text-2xs shadow-[5px_5px_0_-1px_var(--bg-panel),5px_5px_0_0_var(--th)]">
        <em className="text-text-muted not-italic">Question</em>
        <b className="line-clamp-2 font-semibold text-text">{a.cards[0]?.front}</b>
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
        {a.attempts.slice(0, 3).map((t, i) => {
          const ok = t.score != null && !!t.total && t.score / t.total >= 0.7;
          return <Opt key={t.quiz_id} mark={t.score == null ? "ABC"[i] : ok ? "✓" : "✕"} on={t.score == null ? undefined : ok ? "yes" : "no"}>{t.score != null && t.total ? `${t.score} of ${t.total} right` : t.concept_name}</Opt>;
        })}
      </>
    );
    case "mistakes": {
      const m = a.items[0];
      return m ? <><b className="line-clamp-2 font-semibold text-text">{m.question}</b><Opt mark="✕" on="no">{m.yours}</Opt><Opt mark="✓" on="yes">{m.right}</Opt></> : null;
    }
    case "sheet": return (
      <>
        <span className={HEAD}>{a.title}</span>
        {a.takeaways[0] && <span className={KEY}>{a.takeaways[0]}</span>}
        {a.rows.slice(0, 2).map((r) => <span key={r.label} className={ROW}><b className="font-semibold text-text">{r.label}</b><em className="text-text-muted not-italic">{r.cells.join(" · ")}</em></span>)}
      </>
    );
    case "guide": return (
      <>
        <span className={HEAD}>{a.title}</span>
        <span className="flex gap-0.5">
          {a.card.bars.map((b, i) => <i key={i} className="h-[5px] rounded-[2px]" style={{ flex: Math.max(b.weight, 1), background: tierFill(b.tier) }} />)}
        </span>
        {a.card.bars.slice(0, 3).map((b, i) => <span key={i} className={ROW}><b className="font-semibold text-text">{String(i + 1).padStart(2, "0")}</b><em className="truncate text-text-muted not-italic">{b.title}</em></span>)}
      </>
    );
    case "map": return (
      <svg viewBox="0 0 160 80" width="100%" height="100%" fill="none">
        <path d="M24 22 60 52 104 50 138 22M60 52 52 74M92 22 60 52" stroke="var(--border-strong)" strokeWidth="1.5" />
        <circle cx="24" cy="22" r="7" fill="var(--state-mastery)" /><circle cx="60" cy="52" r="7" fill="var(--state-struggle)" />
        <circle cx="104" cy="50" r="5" fill="var(--state-struggle)" /><circle cx="138" cy="22" r="7" fill="var(--state-mastery)" />
        <circle cx="92" cy="22" r="6" fill="var(--state-progress)" /><circle cx="52" cy="74" r="4" fill="var(--state-struggle)" />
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
        "relative flex h-28 flex-col justify-center gap-[5px] overflow-hidden rounded-md border px-3 py-2.5 text-left font-sans text-[9px] leading-[1.35] text-text-dim",
        "border-[color-mix(in_srgb,var(--th)_30%,var(--border))] bg-[color-mix(in_srgb,var(--th)_8%,var(--bg-subtle))]",
        "before:absolute before:inset-x-0 before:top-0 before:h-[3px] before:bg-(--th) before:content-['']",
        "[--progress-dot-todo:5px] [--progress-dot:6px] [&_b]:font-semibold [&_b]:text-text",
        className,
      )}>
      <span className="absolute top-2 right-2 text-(--th) opacity-80"><Icon name={KIND[a.kind].icon} size={12} /></span>
      {body(a)}
    </span>
  );
}
