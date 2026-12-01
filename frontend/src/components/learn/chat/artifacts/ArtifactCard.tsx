"use client";
// An artifact as a chat message carries it (Chat.dc.html `.x-art`): its
// miniature, title and a line under it, and View (Open while it is open).
import React from "react";
import { cn } from "@/lib/cn";
import { KIND, artifactMeta, leanKind, type Artifact } from "./model";
import { Thumb } from "./Thumb";

export function ArtifactCard({ a, open, sub, onOpen }: {
  a: Artifact;
  /** It is the one open in the pane. */
  open: boolean;
  /** The line under the title; the kind and what is in it by default. */
  sub?: string;
  onOpen: () => void;
}) {
  const line = leanKind(a.title, sub ?? `${KIND[a.kind].label} · ${artifactMeta(a)}`);
  return (
    <button type="button" onClick={onOpen} data-open={open ? "true" : "false"} data-testid={`artifact-card-${a.id}`}
      className={cn("card flex w-[460px] max-w-full items-center gap-3.5 rounded-[14px] py-2 pr-3.5 pl-2 text-left font-sans transition-colors hover:border-accent",
        open && "border-accent")}>
      <Thumb a={a} className="h-[88px] w-[148px] flex-none px-2.5 py-2" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-base font-semibold">{a.title}</span>
        {line && <span className="text-sm text-text-muted">{line}</span>}
      </span>
      <span className="label-micro">{open ? "Open" : "View"}</span>
    </button>
  );
}
