"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getDocuments, getSessions, type Session } from "@/lib/api";
import { courseInTerm, useActiveSemester, type TermScoped } from "@/lib/useActiveSemester";
import { useHiddenArtifactKinds } from "@/lib/useHiddenArtifactKinds";

const NO_MATERIALS: TutorMaterial[] = [];

export type TutorMaterial = {
  id: string; file_name: string; category?: string | null; course_id?: string | null;
  /** Pages (or slides) counted at upload; null when unknown (a DOCX, an old row). */
  page_count?: number | null;
  /** The upload's summary and concept notes (GET /api/documents), for the material artifact's "What it covers". */
  summary?: string | null;
  concept_notes?: { name: string; description?: string | null }[] | null;
};

/**
 * What the Tutor shell lists beside the session: the student's sessions in
 * every course (the sidebar's chats, a course page) and a course page's
 * material. Nothing here is "due" (docs/design/tutor-plans-ui.md rule 2).
 *
 * A read that fails says so (`recentFailed`, `materialsFailed`, each with a
 * retry) instead of reading as "No chats yet" or "No material yet". The
 * course's files are the Library's: while it is hidden (`hide_library`) they
 * are not read, and the list is empty.
 */
export function useTutorLists({ userId, sessionId, sessionClosed }: {
  userId: string | null | undefined;
  /** The session on screen: one the recents do not list yet (a start) and a
   *  close change them; a switch to a listed one, or letting go, does not. */
  sessionId: string | null;
  sessionClosed: boolean;
}) {
  const [recent, setRecent] = useState<Session[] | null>(null);
  const [recentFailed, setRecentFailed] = useState(false);
  const [recentTry, setRecentTry] = useState(0);
  // The last session on screen the recents missed: each is read for once.
  const [unlisted, setUnlisted] = useState<string | null>(null);
  const missed = sessionId && recent && !recent.some((s) => s.id === sessionId) ? sessionId : null;
  if (missed && missed !== unlisted) setUnlisted(missed);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    getSessions(userId, 50)
      .then((r) => {
        if (cancelled) return;
        setRecent(r.sessions ?? []);
        setRecentFailed(false);
      })
      .catch(() => { if (!cancelled) setRecentFailed(true); });
    return () => { cancelled = true; };
  }, [userId, unlisted, sessionClosed, recentTry]);

  const [materials, setMaterials] = useState<TutorMaterial[] | null>(null);
  const [materialsFailed, setMaterialsFailed] = useState(false);
  const filesHidden = useHiddenArtifactKinds().has("material");
  useEffect(() => {
    // The course's material is read once, then kept (the session's artifacts and the course page).
    if (materials !== null || materialsFailed || !userId || filesHidden) return;
    let cancelled = false;
    getDocuments(userId)
      .then((r) => { if (!cancelled) setMaterials(r.documents ?? []); })
      .catch(() => { if (!cancelled) setMaterialsFailed(true); });
    return () => { cancelled = true; };
  }, [materials, materialsFailed, userId, filesHidden]);

  // #866 K31: a rename or a delete the student made here, before the next read
  const renameRecent = useCallback((id: string, topic: string) => {
    setRecent((prev) => prev && prev.map((s) => (s.id === id ? { ...s, topic } : s)));
  }, []);
  const dropRecent = useCallback((id: string) => setRecent((prev) => prev && prev.filter((s) => s.id !== id)), []);

  return {
    recent,
    renameRecent,
    dropRecent,
    /** Present while the last sessions read failed: try it again. */
    retryRecent: recentFailed ? () => setRecentTry((t) => t + 1) : null,
    materials: filesHidden ? NO_MATERIALS : materials,
    /** Present while the material read failed: try it again. */
    retryMaterials: materialsFailed && !filesHidden ? () => setMaterialsFailed(false) : null,
  };
}

/**
 * The courses the Tutor lists, scoped like Learn, Study and Quiz (#866 audit
 * Z65): the active semester's courses (`useActiveSemester`; every course when
 * no semester is chosen, or when none is in the chosen one). When nothing has
 * picked a course yet (no ?course= link), it opens on the first listed one
 * once the semester has been read. The full enrolment stays the Tutor's own:
 * a ?course= link and an open session in a past-term course still reach it.
 */
export function useTutorCourses<C extends TermScoped & { course_id: string }>(
  courses: C[] | null,
  courseId: string | null,
  setCourseId: (id: string) => void,
): C[] | null {
  const [activeSemester, , semesterHydrated] = useActiveSemester();
  const listed = useMemo(() => {
    if (!courses || !activeSemester) return courses;
    const inTerm = courses.filter((c) => courseInTerm(c, activeSemester));
    return inTerm.length > 0 ? inTerm : courses;
  }, [courses, activeSemester]);
  useEffect(() => {
    if (!semesterHydrated || courseId !== null || !listed?.length) return;
    setCourseId(listed[0].course_id);
  }, [semesterHydrated, courseId, listed, setCourseId]);
  return listed;
}
