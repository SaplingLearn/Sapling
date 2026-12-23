"use client";
import React from "react";
import { cn } from "@/lib/cn";

export type StatusTone = "ok" | "off" | "attention";

const DOT: Record<StatusTone, string> = {
  ok: "bg-positive",
  off: "bg-ink-400",
  attention: "bg-err",
};

/**
 * StatusDot — a connection's or a link's state as a small colored dot and a
 * word: green `ok` (Connected, Linked), gray `off` (Not connected), red
 * `attention` (Sign in again, Sync failed). The dot is decorative; the word
 * carries the meaning, in the dim text colour, so it never relies on colour.
 * `md` (13px) in a card header, `sm` (12px) in a list. Not a Chip: status
 * here is a quiet fact, not a label to scan for.
 */
export function StatusDot({
  tone,
  size = "md",
  children,
  testid,
  className,
}: {
  tone: StatusTone;
  size?: "sm" | "md";
  children: React.ReactNode;
  testid?: string;
  className?: string;
}) {
  return (
    <span
      data-testid={testid}
      data-tone={tone}
      className={cn(
        "inline-flex items-center gap-1.5 font-medium text-text-dim whitespace-nowrap",
        size === "md" ? "text-md" : "text-sm",
        className,
      )}
    >
      <span aria-hidden className={cn("w-2 h-2 rounded-full shrink-0", DOT[tone])} />
      {children}
    </span>
  );
}
