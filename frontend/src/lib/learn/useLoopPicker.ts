"use client";
/**
 * The courses the student is enrolled in and the open loop sessions of the one
 * on screen — what the session picker lists, and the one read it owns
 * (GET /api/courses).
 *
 * `complete` is K29: the list holds every open session, so a row the cap left
 * out is found by id instead (see the session flow's `resumeUnlisted`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCourses, type EnrolledCourse, type LoopOpenSession, type SessionKind } from "@/lib/api";
import { useTutorCourses } from "@/components/learn/tutor/useTutorLists";

export interface LoopPicker {
  courses: EnrolledCourse[] | null;
  courseId: string | null;
  setCourseId: React.Dispatch<React.SetStateAction<string | null>>;
  /** The courses the sidebar lists, in its own order. */
  listedCourses: EnrolledCourse[] | null;
  course: EnrolledCourse | null;
  /** null = loading. */
  openSessions: LoopOpenSession[] | null;
  setOpenSessions: React.Dispatch<React.SetStateAction<LoopOpenSession[] | null>>;
  /** K29: the list holds every open session. */
  openComplete: boolean;
  setOpenComplete: (complete: boolean) => void;
  sessionsError: boolean;
  setSessionsError: (failed: boolean) => void;
  loadCourses: () => Promise<void>;
  dropFromPicker: (sid: string) => void;
  /** List a session the first /probe/next materialised, at the picker's front. */
  listStarted: (sid: string, topic: string, kind: SessionKind) => void;
}

export function useLoopPicker(userId: string, deepLinkCourse: string): LoopPicker {
  const [courses, setCourses] = useState<EnrolledCourse[] | null>(null);
  const [courseId, setCourseId] = useState<string | null>(null);
  const listedCourses = useTutorCourses(courses, courseId, setCourseId);
  const [openSessions, setOpenSessions] = useState<LoopOpenSession[] | null>(null);
  const [openComplete, setOpenComplete] = useState(true);
  const [sessionsError, setSessionsError] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const course = useMemo(() => courses?.find((c) => c.course_id === courseId) ?? null, [courses, courseId]);

  const loadCourses = useCallback(async () => {
    if (!userId) return;
    try {
      const r = await getCourses(userId);
      if (!mounted.current) return;
      const list = r.courses ?? [];
      setCourses(list);
      // ?course= picks the course when the student is enrolled in it
      setCourseId((prev) => prev ?? list.find((c) => c.course_id === deepLinkCourse)?.course_id ?? null); // else useTutorCourses picks
    } catch {
      if (mounted.current) setSessionsError(true);
    }
  }, [userId, deepLinkCourse]);

  const dropFromPicker = useCallback((sid: string) => {
    setOpenSessions((prev) => (prev ?? []).filter((s) => s.session_id !== sid));
  }, []);

  const listStarted = useCallback((sid: string, topic: string, kind: SessionKind) => {
    setOpenSessions((prev) => {
      const list = prev ?? [];
      if (list.some((x) => x.session_id === sid)) return list;
      const row: LoopOpenSession = {
        session_id: sid, topic, started_at: new Date().toISOString(),
        phase: kind === "chat" ? "teach" : "probe", kind,
      };
      return [row, ...list];
    });
  }, []);

  return {
    courses, courseId, setCourseId, listedCourses, course,
    openSessions, setOpenSessions, openComplete, setOpenComplete,
    sessionsError, setSessionsError, loadCourses, dropFromPicker, listStarted,
  };
}
