"use client";
import React from "react";

import type { EnrolledCourse } from "@/lib/api";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { GuideCard } from "@/lib/studyGuide/types";

export interface GuidesState {
  guides: GuideCard[];
  /** The list has not answered yet (first load, or a retry). */
  loading: boolean;
  /** The last load failed: an empty list here is not "no guides". */
  failed: boolean;
  reload: () => void;
}

/**
 * The student's guides, through the read cache (the Study hub reads the same
 * key, so arriving from it paints the list at once). A failed refresh of a
 * list already in hand keeps that list; only a first read that failed is
 * `failed`.
 */
export function useGuides(userId: string): GuidesState {
  const read = useRead(userId ? reads.guides(userId) : null);
  const guides = React.useMemo(() => read.data?.guides ?? [], [read.data]);
  const failed = read.data === undefined && !!read.error;
  React.useEffect(() => {
    if (failed) console.error("study guides load failed", read.error);
  }, [failed, read.error]);
  const { reload } = read;
  return {
    guides,
    loading: read.data === undefined && !read.error,
    failed,
    reload: React.useCallback(() => { void reload(); }, [reload]),
  };
}

export interface EnrolledState {
  /** Every course the student is enrolled in, whatever the term. */
  enrolled: EnrolledCourse[];
  /** The course list has answered. */
  ready: boolean;
  /** The course list could not be read, so an empty one says nothing. */
  failed: boolean;
  reload: () => void;
}

/** The student's courses (the key the page's sidebar reads too), for the New
 *  study guide dialog and each card's class colour. */
export function useEnrolled(userId: string): EnrolledState {
  const read = useRead(userId ? reads.courses(userId) : null);
  const enrolled = React.useMemo(() => read.data?.courses ?? [], [read.data]);
  const { reload } = read;
  return {
    enrolled,
    ready: read.data !== undefined,
    failed: read.data === undefined && !!read.error,
    reload: React.useCallback(() => { void reload(); }, [reload]),
  };
}
