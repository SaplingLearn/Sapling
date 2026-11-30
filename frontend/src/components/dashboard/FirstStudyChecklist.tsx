"use client";

import Link from "next/link";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { Check } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { getDocuments, type EnrolledCourse } from "@/lib/api";
import { studyHref } from "@/lib/toolHrefs";
import type { Document } from "@/lib/types";
import { useIsNavHidden } from "@/lib/useNavHidden";

type Props = {
  userId: string;
  courses: EnrolledCourse[];
  hasStudyHistory: boolean;
  disabled?: boolean;
  compact?: boolean;
  onAddCourse: () => void;
};

type DocumentProgress =
  | { status: "loading" | "error" }
  | { status: "ready"; courseIds: Set<string> };

const steps = ["Add a course", "Add a document", "Open Study"];

function subscribeToStorage(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

function openedOnServer() {
  return null;
}

export function FirstStudyChecklist(props: Props) {
  const hidden = useIsNavHidden();
  if (props.disabled || !props.userId || props.hasStudyHistory || hidden("/library") || hidden("/study")) return null;
  return <Checklist key={props.userId} {...props} />;
}

function Checklist({ userId, courses, compact, onAddCourse }: Props) {
  const heading = useId();
  const storageKey = "sapling.first-study-opened:" + userId;
  const [openedHere, setOpenedHere] = useState(false);
  const savedOpened = useSyncExternalStore(subscribeToStorage, () => {
    try {
      return window.localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  }, openedOnServer);
  const opened = openedHere || savedOpened;
  const [progress, setProgress] = useState<DocumentProgress>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const hasCourses = courses.length > 0;

  useEffect(() => {
    if (opened !== false || !hasCourses) return;
    let current = true;
    async function load() {
      try {
        const { documents }: { documents: Document[] } = await getDocuments(userId);
        const courseIds = new Set<string>();
        for (const doc of documents) {
          if (doc.course_id && !doc.deleted_at) courseIds.add(doc.course_id);
        }
        if (current) setProgress({ status: "ready", courseIds });
      } catch {
        if (current) setProgress({ status: "error" });
      }
    }
    void load();
    return () => { current = false; };
  }, [userId, hasCourses, opened, attempt]);

  if (opened !== false) return null;

  const courseWithDocument = progress.status === "ready"
    ? courses.find(course => progress.courseIds.has(course.course_id))
    : undefined;
  const course = courseWithDocument ?? courses[0];
  const step = courseWithDocument ? 2 : course ? 1 : 0;
  const courseName = course?.course_code || course?.course_name;

  function finish() {
    setOpenedHere(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      // The checklist still closes if storage is unavailable.
    }
  }

  return (
    <section aria-labelledby={heading} className={compact ? "mx-5 mt-2" : "mx-8 mt-4"}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-border bg-bg-panel px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 id={heading} className="font-serif text-xl font-semibold text-text">Start your first study session</h2>
          <ol className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-base">
            {steps.map((label, index) => (
              <li key={label} aria-current={index === step ? "step" : undefined} className={index === step ? "font-semibold text-text" : "text-text-dim"}>
                {index < step ? (
                  <><Check aria-hidden="true" className="mr-1 inline size-4 text-accent" /><span className="sr-only">Completed: </span></>
                ) : <span className="mr-1" aria-hidden="true">{index + 1}.</span>}
                {label}
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!course ? (
            <Button variant="primary" onClick={onAddCourse}>Add a course</Button>
          ) : courseWithDocument ? (
            <Link className="btn btn--primary" href={studyHref(course.course_id)} onNavigate={finish}>Open Study for {courseName}</Link>
          ) : progress.status === "loading" ? (
            <p role="status" className="text-base text-text-dim">Checking your Library…</p>
          ) : progress.status === "error" ? (
            <>
              <p role="status" className="text-base text-text-dim">Couldn’t check your Library.</p>
              <Button onClick={() => { setProgress({ status: "loading" }); setAttempt(value => value + 1); }}>Retry</Button>
            </>
          ) : (
            <Link className="btn btn--primary" href={`/library?course=${encodeURIComponent(course.course_id)}`}>Add a document to {courseName}</Link>
          )}
        </div>
      </div>
    </section>
  );
}
