"use client";
// The course page in the chat-first Tutor (`tutor_chat`): the message box
// first (ChatHome's head, with the course's own starts under it), then the
// course's sessions and artifacts on the left and what is ready to learn, what
// is coming up and its materials on the right. An artifact opens full screen
// in place of the page: there is no conversation here to keep beside it.
// Each fact shows once: a ready concept is a tile (so the suggestions do not
// offer it again), a due review is the sidebar's, the course is the TopBar's.
import React, { useState } from "react";
import Link from "next/link";
import { useUser } from "@/context/UserContext";
import { carriesSkill, tierWord } from "@/lib/levels";
import type { EnrolledCourse, LoopGoal } from "@/lib/api";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { Icon } from "../../Icon";
import { LoadFailed, meterTier } from "../tutor/TutorPages";
import { dueWhen, readyConcepts, useCourseUpcoming } from "../tutor/CourseV2";
import { sessionTitle, shortWhen, type TutorSessionRow } from "../tutor/sessions";
import { ChatHome } from "./ChatHome";
import { ConceptTile } from "./ConceptTile";
import { ArtifactPane, ArtifactTile } from "./artifacts/ArtifactPane";
import { courseArtifactsOf, useCourseArtifacts } from "./artifacts/useCourseArtifacts";
import { useArtifactLinks } from "./artifacts/links";
import { removeArtifact } from "./artifacts/api";
import { useFlag } from "@/context/FlagsContext";
import { sortArtifacts, type Artifact } from "./artifacts/model";

export const CHAT_COURSE_COPY = {
  sessions: "Sessions",
  allSessions: "All sessions",
  noSessions: "No sessions yet. Type above to start one.",
  artifacts: "Artifacts",
  allArtifacts: "All artifacts",
  noArtifacts: "Flashcards, notes, study guides and practice for this course show up here.",
  ready: "Ready to learn",
  readyNone: "Concepts appear here as you learn.",
  comingUp: "Coming up",
  nothingUp: "Nothing coming up.",
  materials: "Materials",
  upload: "Upload",
  noMaterials: "No material yet.",
  open: "Open",
};

/** How many artifact tiles the page shows; the rest are in the pane. */
const TILES = 4;

type Material = { id: string; file_name: string; category?: string | null };

function Section({ id, title, action, children }: { id: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id={id} className="h-serif m-0 text-xl font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const ROW_LINK = "inline-flex items-center gap-1 text-md font-medium text-text-dim hover:text-text";
const LIST = "m-0 list-none divide-y divide-border overflow-hidden rounded-lg border border-border bg-bg-panel p-0";
const ROW = "flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-base hover:bg-bg-soft";

export function ChatCourse({
  course, sessions, concepts, edges, materials, dueCount, libraryHref, busy,
  onRetrySessions, onRetryMaterials, onRetryConcepts, onOpen, onAll, onLearn, onStartCourse, onStartGoal, onType,
}: {
  course: EnrolledCourse;
  sessions: TutorSessionRow[];
  concepts: GraphNode[];
  edges: GraphEdge[];
  materials: Material[] | null;
  dueCount: number | null;
  libraryHref: string | null;
  busy: boolean;
  onRetrySessions?: (() => void) | null;
  onRetryMaterials?: (() => void) | null;
  onRetryConcepts?: (() => void) | null;
  onOpen: (row: TutorSessionRow) => void;
  onAll: () => void;
  onLearn: (concept: { id: string; name: string }) => void;
  onStartCourse: () => void;
  onStartGoal: (topic: string, goal: LoopGoal) => void;
  onType: (text: string) => void;
}) {
  const { userId } = useUser();
  const courseId = course.course_id;
  const [pane, setPane] = useState<{ openId: string | null } | null>(null);
  const ladder = concepts.some(carriesSkill);
  const ready = readyConcepts(concepts, edges);
  const upcoming = useCourseUpcoming(courseId);
  const held = useCourseArtifacts(userId, courseId, true, useFlag("saved_items") === "on");
  const links = useArtifactLinks(courseId);
  const mats = materials ?? [];
  const artifacts: Artifact[] = [
    ...courseArtifactsOf(held.data, courseId),
    ...mats.map((m): Artifact => ({ kind: "material", id: `material:${m.id}`, title: m.file_name, category: m.category ?? null })),
  ];
  const tiles = sortArtifacts(artifacts).filter((a) => a.kind !== "material").slice(0, TILES);
  const openRow = sessions.find((s) => s.open) ?? null;
  const openTitle = openRow ? sessionTitle(openRow, course) : null;
  const word = (score: number | null) => tierWord(meterTier(score, ladder), ladder);

  if (pane) {
    return (
      <ArtifactPane artifacts={artifacts} label={course.course_code || course.course_name} openId={pane.openId}
        setOpenId={(id) => setPane({ openId: id })} wide setWide={() => {}} canDock={false} onClose={() => setPane(null)}
        userId={userId} courseId={courseId} topics={ready.map((c) => c.name)} links={links} word={word}
        onConcept={(id) => { const c = concepts.find((n) => n.id === id); if (c) onLearn({ id: c.id, name: c.name }); }}
        onStartMaterial={(title) => onType(title)} failed={held.data?.failed}
        onMade={(_note, id) => { held.refresh(); if (id) setPane({ openId: id }); }}
        onDelete={(a) => removeArtifact(userId, a).then(held.refresh)} />
    );
  }

  return (
    <ChatHome firstName={null} courseName={course.course_name} courseCode={course.course_code || null}
      continueTitle={openTitle} startWith={null} dueCount={dueCount} dueHref={null} busy={busy} closesCurrent={openTitle}
      onContinue={() => { if (openRow) onOpen(openRow); }} onStart={onStartCourse} onStartWith={onLearn}
      courseId={courseId} nodes={concepts} onStartGoal={onStartGoal} onType={onType}>
      <div className="mt-10 grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] items-start gap-8 text-left max-md:grid-cols-1" data-testid="chat-course" data-course-id={courseId}>
        <div className="flex flex-col gap-8">
          <Section id="chat-course-sessions" title={CHAT_COURSE_COPY.sessions}
            action={sessions.length > 0 && <button type="button" className={ROW_LINK} onClick={onAll} data-testid="chat-course-sessions-all">{CHAT_COURSE_COPY.allSessions}</button>}>
            {onRetrySessions ? <LoadFailed testId="chat-course-sessions-error" what="your past sessions" onRetry={onRetrySessions} />
              : sessions.length > 0 ? (
                <ul className={LIST}>
                  {sessions.slice(0, 4).map((s) => (
                    <li key={s.id}>
                      <button type="button" className={ROW} onClick={() => onOpen(s)} data-testid={`chat-course-session-${s.id}`}>
                        <span className="min-w-0 flex-1 font-semibold">{sessionTitle(s, course)}</span>
                        {s.open ? <span className="chip">{CHAT_COURSE_COPY.open}</span> : <span className="text-md text-text-muted">{shortWhen(s.startedAt)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="m-0 text-md text-text-dim">{CHAT_COURSE_COPY.noSessions}</p>}
          </Section>
          <Section id="chat-course-artifacts" title={CHAT_COURSE_COPY.artifacts}
            action={<button type="button" className={ROW_LINK} onClick={() => setPane({ openId: null })} data-testid="chat-course-artifacts-all">{CHAT_COURSE_COPY.allArtifacts}</button>}>
            {tiles.length > 0 ? (
              <div className="grid grid-cols-2 gap-2.5" data-testid="chat-course-artifact-tiles">
                {tiles.map((a) => <ArtifactTile key={a.id} a={a} onOpen={() => setPane({ openId: a.id })} />)}
              </div>
            ) : held.loading ? null : <p className="m-0 text-md text-text-dim">{CHAT_COURSE_COPY.noArtifacts}</p>}
          </Section>
        </div>
        <div className="flex flex-col gap-8">
          <Section id="chat-course-ready" title={CHAT_COURSE_COPY.ready}>
            {onRetryConcepts ? <LoadFailed testId="chat-course-concepts-error" what="your concepts" onRetry={onRetryConcepts} />
              : ready.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {ready.map((c) => (
                    <ConceptTile key={c.id} name={c.name} score={c.score} ladder={ladder} onClick={() => onLearn({ id: c.id, name: c.name })}
                      testId={`chat-course-ready-${c.id}`} />
                  ))}
                </div>
              ) : <p className="m-0 text-md text-text-dim">{CHAT_COURSE_COPY.readyNone}</p>}
          </Section>
          <Section id="chat-course-coming" title={CHAT_COURSE_COPY.comingUp}>
            {upcoming.failed ? <LoadFailed testId="chat-course-upcoming-error" what="what's coming up" onRetry={upcoming.retry} />
              : upcoming.items === null ? null : upcoming.items.length > 0 ? (
                <ul className={LIST}>
                  {upcoming.items.map((a) => (
                    <li key={a.id} className="flex items-baseline justify-between gap-3 px-4 py-2.5 text-base" data-testid={`chat-course-due-${a.id}`}>
                      <span className="min-w-0 flex-1 font-semibold">{a.title}</span>
                      <span className="text-md text-text-muted">{dueWhen(a.due_date)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="m-0 text-md text-text-dim">{CHAT_COURSE_COPY.nothingUp}</p>}
          </Section>
          <Section id="chat-course-materials" title={CHAT_COURSE_COPY.materials}
            action={libraryHref && <Link href={libraryHref} className={ROW_LINK}><Icon name="up" size={13} /> {CHAT_COURSE_COPY.upload}</Link>}>
            {onRetryMaterials ? <LoadFailed testId="chat-course-materials-error" what="this course's material" onRetry={onRetryMaterials} />
              : materials === null ? null : mats.length > 0 ? (
                <ul className={LIST}>
                  {mats.slice(0, 6).map((m) => (
                    <li key={m.id}>
                      <button type="button" className={ROW} onClick={() => setPane({ openId: `material:${m.id}` })} data-testid={`chat-course-material-${m.id}`}>
                        <span className="min-w-0 flex-1 font-semibold break-words">{m.file_name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : <p className="m-0 text-md text-text-dim">{CHAT_COURSE_COPY.noMaterials}</p>}
          </Section>
        </div>
      </div>
    </ChatHome>
  );
}
