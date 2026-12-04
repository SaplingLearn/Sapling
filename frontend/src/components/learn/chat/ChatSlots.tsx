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
import { varietyFirst, type Artifact } from "./artifacts/model";
import { sessionArtifacts, type SessionArtifactsInput } from "./artifacts/session";
import { useArtifactLinks } from "./artifacts/links";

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
  const links = useArtifactLinks(courseId);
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
  const onMade = (_note: string, id?: string) => { held.refresh(); if (id) setOpenId(id); };
  // No window beside the page (top nav, phone): the artifact takes the page.
  if (openId && !aside) {
    return (
      <ArtifactPane artifacts={artifacts} label={label} openId={openId}
        setOpenId={(id) => setOpenId(id)} wide setWide={() => {}} canDock={false} onClose={() => setOpenId(null)}
        userId={userId} courseId={courseId} topics={[]} links={links} word={word} failed={held.data?.failed} onMade={onMade} />
    );
  }
  return (
    <>
    {/* It opens in the artifacts window beside the page, which keeps the home. */}
    <Presence show={!!openId && !!aside}>
      <ArtifactWindow key="home-artifacts" artifacts={artifacts} label={label} openId={openId} setOpenId={setOpenId}
        onClose={() => setOpenId(null)} userId={userId} courseId={courseId} topics={[]} links={links} word={word}
        failed={held.data?.failed} onMade={onMade} />
    </Presence>
    <ChatHome {...props} firstName={first} waiting={waiting}
      course={current ? {
        code: codeOf(current),
        color: courseColor(current, at),
        options: courses.map((c, i) => ({
          id: c.course_id, code: codeOf(c), name: c.course_code && c.course_name ? c.course_name : null,
          color: courseColor(c, i), current: c.course_id === courseId,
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
export function useSessionArtifacts({ courseId, starting, closed, materials, plan, currentNodeId, cursor, checked, skills, skillWords, hasMap, close }: {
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
}) {
  const { userId } = useUser();
  const held = useCourseArtifacts(userId, courseId);
  const planIds = new Set((plan ?? []).map((c) => c.node_id));
  const artifacts: Artifact[] = [
    ...sessionArtifacts({ plan, currentNodeId, cursor, checked, skills, starting, ladder: skillWords, closed, hasMap, materials, close }),
    ...courseArtifactsOf(held.data, courseId, planIds.size > 0 ? planIds : undefined),
  ];
  return {
    artifacts,
    failed: held.data?.failed,
    refresh: held.refresh,
  };
}

/** The session's artifacts pane, docked beside the conversation or full screen. */
export function RailSlot({ arts, courseId, courseLabel, plan, skillWords, map, sessionId, held, openId, setOpenId, onAsk, onHide }: {
  arts: ReturnType<typeof useSessionArtifacts>;
  courseId: string | null;
  /** The course's code, over the list (the pane holds the session's things and the course's). */
  courseLabel: string;
  /** A graded question is open: nothing is made until it is answered. */
  held: boolean;
  plan: LoopPanelConcept[] | null;
  skillWords: boolean;
  /** The session's concept map (`SessionMap`); absent while the course has no concepts. */
  map?: React.ReactElement;
  sessionId: string | null;
  /** The artifact open in the pane (an artifact card in the chat opens one). */
  openId: string | null;
  setOpenId: (id: string | null) => void;
  /** The open artifact's "Ask Clov" suggestions: sent as the student's message. */
  onAsk?: (text: string) => void;
  onHide: () => void;
}) {
  const { userId } = useUser();
  const links = useArtifactLinks(courseId);
  return (
    <ArtifactWindow artifacts={arts.artifacts} label={courseLabel} openId={openId} setOpenId={setOpenId}
      onClose={onHide} closeTestId="tutor-panel-hide" held={held}
      userId={userId} courseId={courseId} sessionId={sessionId} topics={(plan ?? []).map((c) => c.concept_name).filter(Boolean)} links={links}
      map={map} word={(s) => tierWord(meterTier(s, skillWords), skillWords)} onAsk={onAsk}
      onMade={(_note, id) => { arts.refresh(); if (id) setOpenId(id); }}
      failed={arts.failed} />
  );
}
