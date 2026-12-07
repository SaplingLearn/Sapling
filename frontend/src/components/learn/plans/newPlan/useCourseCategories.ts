"use client";
// The course's roadmap categories ("Foundations", "Recursion", …), read off its
// topic outline exactly as the Study hub and Flashcards read them
// (studyModel `categoriesFromChecklist`). Only read here: generating the
// outline stays the Study hub's job. A failed read (or no outline) is an empty
// map, and the picker falls back to the roadmap's prerequisite layers.
import { useEffect, useState } from "react";
import { categoriesFromChecklist } from "@/components/study/studyModel";
import { getTopicChecklist } from "@/lib/topicChecklistApi";

const NONE: Map<string, string> = new Map();

/** The categories by concept id; null until the read settles. */
export function useCourseCategories(userId: string, courseId: string | null): Map<string, string> | null {
  const key = courseId ? `${userId}|${courseId}` : null;
  const [held, setHeld] = useState<{ key: string; map: Map<string, string> } | null>(null);
  useEffect(() => {
    if (!key || !courseId) return;
    let live = true;
    const settle = (map: Map<string, string>) => { if (live) setHeld({ key, map }); };
    getTopicChecklist(userId, courseId).then(
      (r) => settle(categoriesFromChecklist(r.topics ?? [])),
      () => settle(new Map()),
    );
    return () => { live = false; };
  }, [key, userId, courseId]);
  if (!key) return NONE;
  return held?.key === key ? held.map : null;
}
