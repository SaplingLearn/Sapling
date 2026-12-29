"use client";
/** The reading graphic: a file's own pages, and the course's tree they grow. */
import React from "react";

import type { PdfPages } from "@/lib/pdf/openPdf";
import { sproutConcepts } from "@/lib/upload/sprout";

import { ConceptSprout } from "./ConceptSprout";

export interface ReadingSceneProps {
  /** The file's pages, or null for one with none to show: the tree is the picture. */
  pdf: PdfPages | null;
  course: { id: string; label: string; color: string | null };
  /** Already on this small tree at the start. */
  planted: string[];
  /** Null until the server names the concepts. */
  found: string[] | null;
  /** The server is still working. */
  active: boolean;
  /** Every found concept has landed. */
  onSettled?: () => void;
  testid?: string;
}

export function ReadingScene({ course, planted, found, active, onSettled, testid }: ReadingSceneProps) {
  React.useEffect(() => { if (found) onSettled?.(); }, [found, onSettled]);
  return (
    <ConceptSprout
      courseLabel={course.label}
      courseId={course.id}
      courseColor={course.color}
      concepts={sproutConcepts([planted, found ?? []].map((concepts, finishedSeq) => ({ finishedSeq, concepts })))}
      active={active}
      testid={testid}
    />
  );
}
