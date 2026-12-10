"use client";
/**
 * A Study list page's frame (Quizzes, Flashcards, Study guides): the shared
 * StudyShell with the sidebar from `useListShell`, and a main column that
 * starts with the page's header (./ListParts.tsx `ListHeader`: back chevron to
 * the Study page for the same course, the title, a muted meta line, and any
 * actions on the right) over a hairline.
 *
 * It also mounts the hub's dates editor, which the sidebar's "Add an exam or
 * quiz" and "Edit dates" open.
 *
 * Props:
 *   shell     the page's `useListShell()`.
 *   title     the page's name ("Quizzes").
 *   meta      the line after it ("CS 111 · 3 taken"); optional.
 *   actions   buttons at the header's right end ("Import"); optional.
 *   testId    the main column's data-testid (the page's E2E anchor).
 *   children  the page's sections.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { useIsMobile } from "@/lib/useIsMobile";
import { studyHref } from "@/lib/toolHrefs";
import { DatesEditorModal } from "../DatesEditorModal";
import { ListHeader } from "./ListParts";
import { StudyShell } from "./StudyShell";
import type { ListShell } from "./useListShell";

export interface StudyListShellProps {
  shell: ListShell;
  title: string;
  meta?: string | null;
  actions?: React.ReactNode;
  testId?: string;
  className?: string;
  children: React.ReactNode;
}

export function StudyListShell({ shell, title, meta, actions, testId, className, children }: StudyListShellProps) {
  const isMobile = useIsMobile();
  const { course, editor } = shell;
  return (
    <StudyShell sidebar={shell.sidebar}>
      <div data-testid={testId} className={cn("@container/main flex min-w-0 flex-1 flex-col gap-5 @4xl/hub:pt-1.5", className)}>
        <ListHeader title={title} meta={meta} backHref={shell.sidebar ? studyHref(course?.course_id) : null} actions={actions} />
        {children}
      </div>
      {editor.drafts && course && <DatesEditorModal editor={editor} drafts={editor.drafts} course={course} isMobile={isMobile} />}
    </StudyShell>
  );
}
