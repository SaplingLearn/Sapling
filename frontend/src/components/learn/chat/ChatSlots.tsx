"use client";
// The chat-first Tutor's slots in LoopLearn: New session (the message box and
// the recent artifacts) and the session's panel (the artifacts pane). The
// course page is ChatCourse.
import React, { useEffect, useState } from "react";
import { useUser } from "@/context/UserContext";
import type { EnrolledCourse, LoopPanelConcept, LoopPlanStarting } from "@/lib/api";
import { tierWord } from "@/lib/levels";
import { meterTier } from "../tutor/TutorPages";
import { courseColor } from "../tutor/sessions";
import { ChatHome } from "./ChatHome";
import { ArtifactPane } from "./artifacts/ArtifactPane";
import { useShellAside } from "@/components/ShellAside";
import { ArtifactWindow } from "./ArtifactWindow";
import { Presence } from "../tutor/Presence";
import { RecentArtifacts, RecentArtifactsSkeleton } from "./artifacts/RecentArtifacts";
import { decodeShape, encodeShape, FIRST_LOAD_WAIT_MS, rememberRecentShape, shapeOf, UNSEEN_SHAPE, useRecentShape } from "./artifacts/recentShape";
import { courseArtifactsOf, useCourseArtifacts } from "./artifacts/useCourseArtifacts";
import type { TutorArtifactRow } from "./artifacts/api";
import { varietyFirst, type Artifact } from "./artifacts/model";
import { sessionArtifacts, type SessionArtifactsInput } from "./artifacts/session";
import { useArtifactLinks } from "./artifacts/links";
import { useHiddenArtifactKinds } from "@/lib/useHiddenArtifactKinds";
import { tutorHomeHref, tutorSessionHref } from "@/lib/returnTarget";
import type { PlanContext } from "./artifacts/PlanView";

/** A plan concept's skill, as the panel shows it. */
export type PanelConcept = { nodeId: string; name: string; score: number | null };

/** New session: the greeting, the message box in the chosen course, the starts
 *  under it and the course's recent artifacts; one opens full screen. */
export function HomeSlot({ courses, onCourse, ...props }: Omit<React.ComponentProps<typeof ChatHome>, "firstName" | "course" | "children" | "waiting"> & {
  /** The student's courses, for the box's course menu. */
  courses: EnrolledCourse[];
  /** Move New session to another course. */
  onCourse: (courseId: string) => void;
}) {
  const { username, userId } = useUser();
  const first = username?.trim().split(/\s+/)[0] || null;
  const { courseId } = props;
  const at = courses.findIndex((c) => c.course_id === courseId);
  const current = at >= 0 ? courses[at] : null;
  const codeOf = (c: EnrolledCourse) => c.course_code || c.nickname || c.course_name;
  const held = useCourseArtifacts(userId, courseId);
  // a page opened from here comes back to the Tutor home, on this course
  const links = useArtifactLinks(courseId, tutorHomeHref(courseId));
  const [openId, setOpenId] = useState<string | null>(null);
  const artifacts = courseArtifactsOf(held.data, courseId);
  const recent = varietyFirst(artifacts, artifacts.length);
  // The card's skeleton takes the shape the card had last time, so the home
  // (centred in the page) does not move when the course's reads land.
  // A course this browser has not seen has no shape to draw. On a first load
  // the home waits for the reads (a second at most) and shows itself whole,
  // once. After that it never hides: a switch to an unseen course keeps the
  // shape on screen as its skeleton, and ChatHome glides to the new one.
  const remembered = useRecentShape(userId, courseId);
  const loaded = !held.loading;
  const homeKey = `${userId ?? ""}|${courseId ?? ""}`;
  const [waitedFor, setWaitedFor] = useState<string | null>(null);
  const seen = encodeShape(shapeOf(recent));
  /** The card this home last showed (encoded); null until its first reads land. */
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  if (loaded && lastSeen !== seen) setLastSeen(seen);
  const unseen = remembered === null && !loaded && lastSeen === null;
  useEffect(() => {
    if (!unseen) return;
    const t = window.setTimeout(() => setWaitedFor(homeKey), FIRST_LOAD_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [unseen, homeKey]);
  const waiting = unseen && waitedFor !== homeKey;
  useEffect(() => {
    if (loaded) rememberRecentShape(userId, courseId, seen);
  }, [loaded, userId, courseId, seen]);
  const aside = useShellAside();
  const word = (score: number | null) => tierWord(meterTier(score, false), false);

  const label = current?.course_code || current?.course_name || "Artifacts";
  // No window beside the page (top nav, phone): the artifact takes the page.
  if (openId && !aside) {
    return (
      <ArtifactPane artifacts={artifacts} label={label} openId={openId}
        setOpenId={(id) => setOpenId(id)} wide setWide={() => {}} canDock={false} onClose={() => setOpenId(null)}
        links={links} word={word} failed={held.data?.failed} onDelete={held.remove} />
    );
  }
  return (
    <>
    {/* It opens in the artifacts window beside the page, which keeps the home. */}
    <Presence show={!!openId && !!aside}>
      <ArtifactWindow key="home-artifacts" artifacts={artifacts} label={label} openId={openId} setOpenId={setOpenId}
        onClose={() => setOpenId(null)} links={links} word={word} failed={held.data?.failed} onDelete={held.remove} />
    </Presence>
    <ChatHome {...props} firstName={first} waiting={waiting}
      course={current ? {
        code: codeOf(current),
        color: courseColor(current),
        options: courses.map((c) => ({
          id: c.course_id, code: codeOf(c), name: c.course_code && c.course_name ? c.course_name : null,
          color: courseColor(c), current: c.course_id === courseId,
        })),
        onPick: onCourse,
      } : null}>
      {loaded
        ? <RecentArtifacts artifacts={recent} onOpen={(a) => setOpenId(a.id)} />
        : <RecentArtifactsSkeleton shape={remembered ?? (lastSeen === null ? UNSEEN_SHAPE : decodeShape(lastSeen))} />}
    </ChatHome>
    </>
  );
}

/** The session's artifacts: what the session made (plan, map, summary, its
 *  files) and what the course holds. Read in
 *  LoopLearn so the header's Artifacts button can count them. */
export function useSessionArtifacts({ courseId, starting, closed, materials, plan, currentNodeId, cursor, checked, skills, skillWords, hasMap, close, made = NONE }: {
  courseId: string | null;
  /** Where each planned concept started (`/plan`'s `starting`), for the summary. */
  starting: LoopPlanStarting[];
  /** The session has wrapped up. */
  closed: boolean;
  /** The course's documents, raw (`page_count` gives a material its "14 slides"). */
  materials: SessionArtifactsInput["materials"];
  plan: LoopPanelConcept[] | null;
  currentNodeId: string | null;
  /** The approved plan's cursor, and the concepts graded this session (`planRows`). */
  cursor?: number;
  checked?: readonly string[];
  skills: PanelConcept[];
  /** The map and its meters are on the skill ladder (`lib/levels.ts`). */
  skillWords: boolean;
  /** The session has a concept map to show. */
  hasMap: boolean;
  /** The wrap-up's close, for the summary's readouts and "Next time". */
  close?: SessionArtifactsInput["close"];
  /** Rows the chat made on this screen (a turn's `artifact.row`,
   *  docs/design/tutor-artifacts-in-chat.md): listed at once, before the
   *  course's list is read again (which a new one sets off). */
  made?: readonly TutorArtifactRow[];
}) {
  const { userId } = useUser();
  const held = useCourseArtifacts(userId, courseId);
  const hidden = useHiddenArtifactKinds();
  const planIds = new Set((plan ?? []).map((c) => c.node_id));
  // a row deleted here stays gone, the turn that made it notwithstanding
  const rows = mergeRows(held.data?.made ?? [], made.filter((r) => r.course_id === courseId && !held.removed.has(r.id)));
  const artifacts: Artifact[] = [
    // the course's files follow the Library (`hide_library`), as every kind follows its section
    ...sessionArtifacts({ plan, currentNodeId, cursor, checked, skills, starting, ladder: skillWords, closed, hasMap, materials, close })
      .filter((a) => !hidden.has(a.kind)),
    ...courseArtifactsOf(held.data && { ...held.data, made: rows }, courseId, planIds.size > 0 ? planIds : undefined),
  ];
  // a row made here that the course's list does not hold yet: read it again
  // (a deck's cards, and the row as stored)
  const unread = held.data ? made.filter((r) => !held.data?.made.some((m) => m.id === r.id)).map((r) => r.id).join(",") : "";
  const { refresh } = held;
  useEffect(() => { if (unread) refresh(); }, [unread, refresh]);
  return {
    artifacts,
    /** The stored rows (the course's, and the ones made here): a chat's cards are placed by them. */
    made: rows,
    failed: held.data?.failed,
    refresh,
    /** Delete a stored row (the pane's Delete): gone at once, back if it fails. */
    remove: held.remove,
  };
}

const NONE: readonly TutorArtifactRow[] = [];

/** The course's rows and the ones made on this screen, each once (the course's copy wins). */
function mergeRows(listed: readonly TutorArtifactRow[], made: readonly TutorArtifactRow[]): TutorArtifactRow[] {
  const ids = new Set(listed.map((r) => r.id));
  return [...listed, ...made.filter((r) => !ids.has(r.id))];
}

/** The session's artifacts pane, docked beside the conversation or full screen. */
export function RailSlot({ arts, courseId, skillWords, map, sessionId, openId, setOpenId, onAsk, sessionPlan, onHide }: {
  arts: ReturnType<typeof useSessionArtifacts>;
  courseId: string | null;
  skillWords: boolean;
  /** The session's concept map (`SessionMap`); absent while the course has no concepts. */
  map?: React.ReactElement;
  sessionId: string | null;
  /** The artifact open in the pane (an artifact card in the chat opens one). */
  openId: string | null;
  setOpenId: (id: string | null) => void;
  /** The open artifact's "Ask Clov" suggestions: sent as the student's message. */
  onAsk?: (text: string) => void;
  /** The plan this session belongs to (`useSessionPlan`), for Today's plan; null when none runs it. */
  sessionPlan?: PlanContext | null;
  onHide: () => void;
}) {
  // a page opened from here comes back to this session
  const links = useArtifactLinks(courseId, sessionId ? tutorSessionHref(sessionId) : tutorHomeHref(courseId));
  return (
    <ArtifactWindow artifacts={arts.artifacts} openId={openId} setOpenId={setOpenId}
      onClose={onHide} closeTestId="tutor-panel-hide"
      sessionId={sessionId} links={links}
      map={map} word={(s) => tierWord(meterTier(s, skillWords), skillWords)} onAsk={onAsk} sessionPlan={sessionPlan}
      failed={arts.failed} onDelete={arts.remove} />
  );
}
