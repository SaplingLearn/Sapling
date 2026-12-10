"use client";

/**
 * The Advanced panel's lists: the concepts, the files that tick concepts,
 * and the one file to copy. One box and one row for all three, drawn as the
 * app's own list rows are (`ui/Menu`, the tutor's file picker): the mark,
 * the name, and one muted note at the end.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Skeleton } from "@/components/Skeleton";
import { CheckBox } from "@/components/ui/Menu";
import { cn } from "@/lib/cn";

/** The scrolling box a list sits in. */
export const PICK_LIST = "max-h-60 overflow-y-auto overscroll-contain rounded-md border border-border";

const ROW =
  "flex min-h-10 w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-3 text-left text-base font-medium text-text " +
  "hover:bg-bg-subtle focus-visible:bg-bg-subtle " +
  "aria-disabled:cursor-not-allowed aria-disabled:text-text-muted aria-disabled:hover:bg-transparent";

export interface PickRowProps {
  /** `checkbox`: any number of rows; `radio`: one of the list. */
  role: "checkbox" | "radio";
  checked: boolean;
  /** Still focusable, so a screen reader can read why. */
  disabled?: boolean;
  onPick: () => void;
  name: string;
  /** The muted note at the end of the row. */
  note: string;
  testid: string;
}

export function PickRow({ role, checked, disabled = false, onPick, name, note, testid }: PickRowProps) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onPick();
      }}
      className={cn(ROW, role === "radio" && checked && "bg-accent-soft hover:bg-accent-soft")}
      data-testid={testid}
    >
      {role === "checkbox" ? (
        <CheckBox checked={checked} />
      ) : (
        // One of a list: the chosen row carries the app's check, as a
        // menu's chosen item does. The slot is kept, so names line up.
        <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center text-accent">
          {checked && <Icon name="check" size={14} />}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-sm font-normal text-text-muted">{note}</span>
    </button>
  );
}

/** A list in outline while it is read: rows of the same height. */
export function PickListLoading({ label, testid }: { label: string; testid: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className={PICK_LIST} data-testid={testid}>
      {["46%", "58%", "38%"].map((width) => (
        <div key={width} className="flex min-h-10 items-center gap-3 px-3">
          <Skeleton width={16} height={16} radius="var(--r-xs)" />
          <div className="min-w-0 flex-1">
            <Skeleton width={width} height={13} />
          </div>
          <Skeleton width={64} height={12} />
        </div>
      ))}
    </div>
  );
}
