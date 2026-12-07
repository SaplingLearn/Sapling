"use client";
// An artifact as a chat message carries it (Chat.dc.html `.x-art`): its
// miniature, title and a line under it, and View (Open while it is open).
// In a chat (`beside`, board 6) the card names its kind over the title, says
// what is in it under, and opens beside the chat: "Open beside ›".
import React from "react";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { KIND, artifactMeta, leanKind, type Artifact } from "./model";
import { Thumb } from "./Thumb";
import { SpaceBar } from "@/components/studyGuide/shared/SpaceBar";

export function ArtifactCard({ a, open, sub, onOpen, beside = false }: {
  a: Artifact;
  /** It is the one open in the pane. */
  open: boolean;
  /** The line under the title; the kind and what is in it by default. */
  sub?: string;
  onOpen: () => void;
  /** A chat's card (board 6): the kind over the title, "Open beside ›". */
  beside?: boolean;
}) {
  if (beside) return <BesideCard a={a} open={open} onOpen={onOpen} />;
  const line = leanKind(a.title, sub ?? `${KIND[a.kind].label} · ${artifactMeta(a)}`);
  return (
    <button type="button" onClick={onOpen} data-open={open ? "true" : "false"} data-testid={`artifact-card-${a.id}`}
      className={cn("card flex w-115 max-w-full items-center gap-3.5 rounded-[--spacing(3.5)] py-2 pr-3.5 pl-2 text-left font-sans transition-colors hover:border-accent",
        open && "border-accent")}>
      <Thumb a={a} className="h-22 w-37 flex-none px-2.5 py-2" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-base font-semibold">{a.title}</span>
        {line && <span className="text-sm text-text-muted">{line}</span>}
      </span>
      <span className="label-micro">{open ? "Open" : "View"}</span>
    </button>
  );
}

/** A chat's card: the miniature, then the kind, the title on its own lines
 *  (two at most) and, under it, what is in it beside "Open beside ›". A study
 *  guide has no miniature: it shows Study's own bar under its title. */
function BesideCard({ a, open, onOpen }: { a: Artifact; open: boolean; onOpen: () => void }) {
  const meta = artifactMeta(a);
  return (
    <button type="button" onClick={onOpen} data-open={open ? "true" : "false"} data-testid={`artifact-card-${a.id}`}
      className={cn("card flex w-100 max-w-full items-stretch gap-3.5 rounded-lg p-2 pr-3.5 text-left font-sans transition-colors hover:border-accent",
        open && "border-accent")}>
      {a.kind !== "guide" && <Thumb a={a} className="h-20 w-30 flex-none px-2.5 py-1.5" />}
      <span className={cn("flex min-w-0 flex-1 flex-col justify-center gap-0.5 py-0.5", a.kind === "guide" && "pl-1.5")}>
        <span className="text-sm text-text-muted">{KIND[a.kind].label}</span>
        <span className="line-clamp-2 text-base leading-snug font-semibold" title={a.title}>{a.title}</span>
        {/* A guide is Study's own: its card shows Study's bar (how the guide
            spends its space, by mastery), not a miniature of a page. */}
        {a.kind === "guide" && a.card.bars.length > 0 && (
          <span className="block py-1 [--space-bar-height:--spacing(2.5)]"><SpaceBar bars={a.card.bars} /></span>
        )}
        <span className="flex items-center justify-between gap-3">
          <span className="min-w-0 truncate text-sm text-text-muted">{meta}</span>
          <span className="inline-flex flex-none items-center gap-0.5 text-sm font-semibold text-accent">
            {open ? "Open" : "Open beside"}{!open && <Icon name="chev" size={12} />}
          </span>
        </span>
      </span>
    </button>
  );
}
