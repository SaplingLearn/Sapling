"use client";

/**
 * The Builder's header (`Quiz Launcher 7.dc.html`, every frame): the back
 * link, the title, the course menu, and the two ways into a quiz that skip
 * the picker.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import { BuilderMenu } from "./BuilderMenu";
import type { BuilderCourse } from "./builderModel";

const PILL = cn(
  "inline-flex h-10 items-center gap-2.5 rounded-lg border border-border-strong bg-bg-panel px-3.5 text-md text-text",
  "[--raise:var(--raise-neutral)]",
  q.raised,
);

function Dot({ color }: { color?: string }) {
  return (
    <span
      aria-hidden="true"
      className="size-2.5 shrink-0 rounded-full bg-accent"
      // Runtime: the course's own colour.
      style={color ? { background: color } : undefined}
    />
  );
}

export interface BuilderHeaderProps {
  courseLabel?: string;
  courses?: BuilderCourse[];
  courseId?: string | null;
  onCourse?: (id: string) => void;
  backLabel?: string;
  onBack?: () => void;
  onFiles?: () => void;
  onReviews?: () => void;
}

export function BuilderHeader({
  courseLabel,
  courses,
  courseId,
  onCourse,
  backLabel,
  onBack,
  onFiles,
  onReviews,
}: BuilderHeaderProps) {
  const current = courses?.find((c) => c.id === courseId) ?? courses?.[0];
  // One course is not a choice, so it is a label and not a menu.
  const menu = courses && courses.length > 1 && onCourse;

  return (
    <header className="flex flex-wrap items-center gap-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label={`Back to ${backLabel ?? "the previous page"}`}
          className="-ml-1 inline-flex h-9 items-center gap-1 rounded-sm pl-1 pr-2.5 text-md font-medium text-text-muted hover:bg-bg-subtle hover:text-text"
          data-testid="quiz-v2-builder-back"
        >
          <Icon name="chevron-left" size={16} />
          {backLabel ?? "Back"}
        </button>
      )}
      <h1 className="font-serif text-3xl font-medium leading-tight text-text">Quiz Builder</h1>
      {current && menu ? (
        <BuilderMenu
          label="Course"
          testid="quiz-v2-builder-course"
          panelWidth="w-85"
          triggerClass={PILL}
          options={courses.map((c) => ({
            id: c.id,
            label: c.label,
            sub: c.exam,
            leading: <Dot color={c.color} />,
            selected: c.id === current.id,
          }))}
          renderLabel={(o) => {
            const c = courses.find((x) => x.id === o.id);
            return (
              <span className="text-md font-bold text-text">
                {o.label}
                {c?.name && <span className="ml-1 font-normal text-text-muted">{c.name}</span>}
              </span>
            );
          }}
          onPick={(id) => onCourse(id)}
        >
          {(open) => (
            <>
              <Dot color={current.color} />
              <span className="font-bold">{current.label}</span>
              {current.exam && <span className="text-text-muted">{current.exam}</span>}
              <span aria-hidden="true" className={cn("ml-0.5 transition-transform", open && "rotate-180")}>
                <Icon name="chevron-down" size={11} />
              </span>
            </>
          )}
        </BuilderMenu>
      ) : current || courseLabel ? (
        <span
          className={cn(PILL, "shadow-none")}
          data-testid="quiz-v2-builder-course-label"
        >
          <Dot color={current?.color} />
          <span className="font-bold">{current?.label ?? courseLabel}</span>
          {current?.exam && <span className="text-text-muted">{current.exam}</span>}
        </span>
      ) : null}
      <span className="flex-1" />
      {/* §16, beside Practice from your files: both are ways INTO a quiz
          that skip the picker, and a student clearing a backlog should not
          have to build one concept at a time. */}
      {onReviews && (
        <button
          type="button"
          onClick={onReviews}
          className={cn(
            "inline-flex h-10 items-center gap-2 rounded-lg border-[1.5px] border-border bg-bg-panel px-4 text-md font-bold text-text",
            "[--raise:var(--raise-neutral)]",
            q.raised,
          )}
          data-testid="quiz-v2-builder-reviews"
        >
          Quick reviews
        </button>
      )}
      {onFiles && (
        <button
          type="button"
          onClick={onFiles}
          className={cn(
            "inline-flex h-10 items-center gap-2 rounded-lg border-[1.5px] border-accent-border bg-accent-soft px-4 text-md font-bold text-brand-forest",
            "[--raise:var(--sap-200)]",
            q.raised,
          )}
          data-testid="quiz-v2-builder-files"
        >
          <Icon name="upload" size={16} />
          Practice from your files
        </button>
      )}
    </header>
  );
}
