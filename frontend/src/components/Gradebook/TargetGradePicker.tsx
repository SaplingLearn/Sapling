"use client";
import React from "react";
import { Icon } from "@/components/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/Popover";
import { cn } from "@/lib/cn";
import type { LetterScaleTier } from "@/lib/types";

/**
 * The composition's "Target" choice: which letter the status line counts
 * towards. "" is the next letter up. The trigger reads like a SearchFieldMenu
 * ("Target  A ⌄"); the choices are a compact grid of the course's letters in a
 * Popover, since a letter scale is a dozen options, too tall for a menu list.
 */
export function TargetGradePicker({
  scale,
  value,
  onChange,
}: {
  scale: LetterScaleTier[];
  value: string;
  onChange: (letter: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const tiers = React.useMemo(() => [...scale].sort((a, b) => b.min - a.min), [scale]);
  const pick = (letter: string) => {
    onChange(letter);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid="gradebook-target-grade"
          aria-label={`Target grade: ${value || "Next grade"}`}
          className="group inline-flex items-center gap-1 h-7 px-2 shrink-0 rounded-sm whitespace-nowrap text-md text-text-muted cursor-pointer hover:bg-bg-subtle data-[state=open]:bg-bg-soft"
        >
          Target
          <span className="font-semibold text-text">{value || "Next grade"}</span>
          <span
            aria-hidden="true"
            className="grid transition-transform duration-[var(--dur-fast)] group-data-[state=open]:rotate-180 motion-reduce:transition-none"
          >
            <Icon name="chevron-down" size={10} />
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent label="Target grade" align="end" width="w-56" className="p-2 gap-1.5">
        <TargetOption active={value === ""} onClick={() => pick("")} className="w-full justify-start px-2.5">
          Next grade
        </TargetOption>
        <div className="grid grid-cols-4 gap-1">
          {tiers.map((tier) => (
            <TargetOption
              key={tier.letter}
              active={value === tier.letter}
              onClick={() => pick(tier.letter)}
              title={`${tier.letter}: ${tier.min}% and up`}
              testid={`gradebook-target-grade-${tier.letter}`}
            >
              {tier.letter}
            </TargetOption>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function TargetOption({
  active,
  onClick,
  title,
  testid,
  className,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title?: string;
  testid?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      data-testid={testid}
      onClick={onClick}
      className={cn(
        "inline-flex items-center justify-center h-8 rounded-sm border-0 text-md font-sans cursor-pointer [transition:background-color_var(--dur-fast)_var(--ease)]",
        active ? "bg-accent text-accent-fg font-semibold" : "bg-transparent text-text hover:bg-bg-subtle",
        className,
      )}
    >
      {children}
    </button>
  );
}
