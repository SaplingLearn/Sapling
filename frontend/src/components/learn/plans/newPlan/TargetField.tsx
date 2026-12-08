"use client";
// Step 1, "Studying for": the targets as option cards filling the column's
// width, one checked (a radiogroup: arrows move the choice, as native radios
// do). The pre-selected one wears its "Next exam" tag; "My own pick" is dashed.
import React, { useRef } from "react";
import { cn } from "@/lib/cn";
import type { PlanTarget } from "@/lib/plans/types";
import { EdgeTag, PlanField, TargetIcon } from "./bits";
import { defaultTag, targetSub, targetTestId } from "./model";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

function TargetCard({ target, checked, tag, onPick }: { target: PlanTarget; checked: boolean; tag: string | null; onPick: () => void }) {
  const ghost = target.kind === "custom";
  return (
    <button type="button" role="radio" aria-checked={checked} tabIndex={checked ? 0 : -1} onClick={onPick}
      data-testid={targetTestId(target)}
      className={cn(
        "relative flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-md border border-border bg-bg-panel px-3.5 py-2.5 text-left font-sans text-inherit shadow-sm",
        "[transition:border-color_var(--dur-fast)_var(--ease),_background-color_var(--dur-fast)_var(--ease)] hover:border-border-strong",
        ghost && "border-dashed bg-transparent shadow-none",
        checked && "border-brand-forest bg-sap-50 shadow-[inset_0_0_0_--spacing(0.25)_var(--brand-forest)] hover:border-brand-forest",
      )}>
      <b className="flex items-center gap-1.75 text-base font-semibold text-text">
        <TargetIcon kind={target.kind} className={checked ? "text-brand-forest" : "text-text-muted"} />
        <span className="truncate">{target.title}</span>
      </b>
      <span className="truncate text-sm text-text-muted">{targetSub(target)}</span>
      {tag && <EdgeTag tone="next" testId="new-plan-target-tag">{tag}</EdgeTag>}
    </button>
  );
}

export function TargetField({ targets, value, defaultIndex, onChange }: {
  targets: readonly PlanTarget[];
  value: number;
  defaultIndex: number;
  onChange: (index: number) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = STEP[e.key];
    if (!step || targets.length === 0) return;
    e.preventDefault();
    const next = (value + step + targets.length) % targets.length;
    onChange(next);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };
  return (
    <PlanField step={1} label="Studying for">
      <div ref={group} role="radiogroup" aria-label="Studying for" onKeyDown={onKeyDown} data-testid="new-plan-targets"
        className="grid grid-cols-[repeat(auto-fill,minmax(--spacing(48),1fr))] gap-2.5">
        {targets.map((t, i) => (
          <TargetCard key={`${t.kind}:${t.ref_id ?? ""}`} target={t} checked={i === value}
            tag={i === defaultIndex ? defaultTag(t) : null} onPick={() => onChange(i)} />
        ))}
      </div>
    </PlanField>
  );
}
