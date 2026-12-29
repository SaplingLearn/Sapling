"use client";
/**
 * The document's real first page, drawn over the Library's own stand-ins: the
 * list row's format tile and the panel card's sheet of paper.
 *
 * The stand-in is always there underneath at its own fixed size, so nothing
 * moves when the picture arrives. No preview (`has_preview`), not loaded yet,
 * or a failed request all leave exactly the stand-in.
 */
import React from "react";

import { documentThumbnailUrl } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { Document as Doc } from "@/lib/types";

import type { RowView } from "./rowModel";

type Phase = "waiting" | "shown" | "failed";
/** Page one's own shape, width over height, once it is known. */
type OnPhase = (phase: Phase, shape?: number) => void;

/** Page one as an image: fetched as it nears the screen, unseen until it is whole. */
function FirstPage({ docId, phase, onPhase, className }: {
  docId: string;
  phase: Phase;
  onPhase: OnPhase;
  className: string;
}) {
  if (phase === "failed") return null;
  return (
    // A plain img: next/image would proxy the student's private page through
    // the optimiser. The title beside it names the document, so no alt text.
    <img
      src={documentThumbnailUrl(docId)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      data-testid={`library-preview-${docId}`}
      data-phase={phase}
      onLoad={e => onPhase("shown", e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
      onError={() => onPhase("failed")}
      className={cn("absolute inset-0 size-full object-cover object-top", phase === "shown" ? "opacity-100" : "opacity-0", className)}
    />
  );
}

/** The list row's tile: the format on its colour, or the page with the format along its foot. */
export function FormatTile({ doc, view }: { doc: Doc; view: RowView }) {
  const [phase, setPhase] = React.useState<Phase>("waiting");
  const page = doc.has_preview === true && phase === "shown";
  const holdsPage = doc.has_preview === true && phase !== "failed";
  return (
    <span
      title={`${view.typeLabel} · ${view.fmt}`}
      className={cn("w-7.5 h-9.5 rounded-[5px] text-sidenav-fg grid box-border font-sans text-[8px] font-semibold leading-none tracking-[0] text-center shrink-0 overflow-hidden", holdsPage && "relative", page ? "items-end border border-border-strong" : "place-items-center")}
      style={{ background: view.fmtColor }}
    >
      {doc.has_preview === true && (
        <FirstPage docId={doc.id} phase={phase} onPhase={p => setPhase(p)} className="bg-accent-fg" />
      )}
      <span className={page ? "relative py-0.5" : undefined} style={page ? { background: view.fmtColor } : undefined}>
        {view.fmt}
      </span>
    </span>
  );
}

/**
 * The panel card's paper: the page itself once it loads, else the sheet drawn
 * from the summary. A slide is wider than it is tall, so its paper takes the
 * slide's shape rather than cropping its sides; the card around it is fixed.
 */
export function CardPage({ doc, children }: { doc: Doc; children: React.ReactNode }) {
  const [page, setPage] = React.useState<{ phase: Phase; shape?: number }>({ phase: "waiting" });
  const slide = page.phase === "shown" && page.shape !== undefined && page.shape > 1 ? page.shape : null;
  const holdsPage = doc.has_preview === true && page.phase !== "failed";
  return (
    <div
      className={cn("bg-accent-fg [border-radius:4px_4px_0_0] [box-shadow:0_1px_3px_rgba(25,37,11,0.12)] pt-4 px-4 pb-0 box-border flex flex-col gap-1.5", holdsPage && "relative", slide ? "overflow-hidden rounded-b-xs" : "h-55")}
      style={slide ? { aspectRatio: slide } : undefined}
    >
      {children}
      {doc.has_preview === true && (
        <FirstPage docId={doc.id} phase={page.phase} onPhase={(phase, shape) => setPage({ phase, shape })} className="rounded-t-xs bg-accent-fg" />
      )}
    </div>
  );
}

/** Enter or a double-click on the row itself opens it, never one on a control inside it. */
export function onRowItself(e: React.SyntheticEvent): boolean {
  const control = (e.target as Element).closest("button, a, input");
  return !control || !e.currentTarget.contains(control);
}
