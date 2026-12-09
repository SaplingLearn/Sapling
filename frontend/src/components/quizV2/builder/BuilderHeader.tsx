"use client";

/**
 * The Builder's header (`Quiz Launcher 7.dc.html`, every frame): the back
 * link, the title, the course menu, and the two ways into a quiz that skip
 * the picker.
 *
 * Drawn with the house pieces: the title is `TopBar`'s (`.h-serif` at the
 * screen-title size), every button is a `ui/Button`, the course menu is
 * `ui/Menu` (through `BuilderMenu`) and a lone course is a `ui/Chip`.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import { BuilderMenu } from "./BuilderMenu";
import type { BuilderCourse } from "./builderModel";

/** The 3D style's hook, inert while the quiz is flat (`quizV2.module.css`). */
const RAISE = cn("[--raise:var(--raise-neutral)]", q.raised);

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
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3">
      {onBack && (
        <Button
          variant="ghost"
          onClick={onBack}
          aria-label={`Back to ${backLabel ?? "the previous page"}`}
          // The same back link as Setup's header, a step later in the flow.
          className="-ml-2 gap-1 px-2 text-text-dim"
          data-testid="quiz-v2-builder-back"
        >
          <Icon name="chevron-left" size={16} />
          {backLabel ?? "Back"}
        </Button>
      )}
      <h1 className="h-serif m-0 text-4xl text-text">Quiz Builder</h1>
      {current && menu ? (
        <BuilderMenu
          label="Course"
          testid="quiz-v2-builder-course"
          panelWidth="w-85"
          triggerClass={RAISE}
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
              <>
                {o.label}
                {c?.name && <span className="ml-1.5 font-normal text-text-muted">{c.name}</span>}
              </>
            );
          }}
          onPick={(id) => onCourse(id)}
        >
          <Dot color={current.color} />
          <span className="font-semibold">{current.label}</span>
          {current.exam && <span className="text-text-muted">{current.exam}</span>}
        </BuilderMenu>
      ) : current || courseLabel ? (
        <Chip icon={<Dot color={current?.color} />} data-testid="quiz-v2-builder-course-label">
          <span className="font-semibold text-text">{current?.label ?? courseLabel}</span>
          {current?.exam && <span>{current.exam}</span>}
        </Chip>
      ) : null}
      {/* §16, beside Practice from your files: both are ways INTO a quiz
          that skip the picker, and a student clearing a backlog should not
          have to build one concept at a time. */}
      {(onReviews || onFiles) && (
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {onReviews && (
            <Button onClick={onReviews} className={RAISE} data-testid="quiz-v2-builder-reviews">
              Quick reviews
            </Button>
          )}
          {onFiles && (
            <Button
              onClick={onFiles}
              className={cn("[--raise:var(--sap-200)]", q.raised)}
              data-testid="quiz-v2-builder-files"
            >
              <Icon name="upload" size={14} />
              Practice from your files
            </Button>
          )}
        </div>
      )}
    </header>
  );
}
