"use client";
// The course page in the chat-first Tutor (design Chat.dc.html, Course page):
// "Show sessions" pinned in the top-left corner while the sidebar is hidden,
// the course's head, then two columns. On the left the message box with the
// course's starts under it, the course's sessions and its artifacts; on the
// right where the student is on the course's concepts, what is coming up and
// the course's materials. An artifact opens full screen in place of the page:
// there is no conversation here to keep beside it.
import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { carriesSkill, tierWord } from "@/lib/levels";
import type { EnrolledCourse, LoopGoal } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import { LoadFailed, meterTier } from "../tutor/TutorPages";
import { sessionDay, useCourseUpcoming, weakestStarted, whereYouAre } from "../tutor/course";
import { sessionTitle, type TutorSessionRow } from "../tutor/sessions";
import { usePrepare } from "./intents";
import { MessageBox, Suggestions } from "./MessageBox";
import { ConceptTile } from "./ConceptTile";
import { ArtifactPane, ArtifactTile } from "./artifacts/ArtifactPane";
import { materialCount } from "./artifacts/SessionViews";
import { courseArtifactsOf, useCourseArtifacts } from "./artifacts/useCourseArtifacts";
import { useArtifactLinks } from "./artifacts/links";
import { type Artifact, varietyFirst } from "./artifacts/model";
import { CourseHead, CourseShowSessions } from "./course/CourseHead";
import { Button } from "@/components/ui";
import { CARD_LINK, CourseCard, CourseNote, CourseRow, CourseRows, CourseSection } from "./course/CourseCard";
import { ComingUpCard } from "./course/ComingUpCard";
import { useTileRow } from "./course/useTileRow";
import { cn } from "@/lib/cn";
import { COURSE_GUTTER } from "../tutor/gutter";
import { useShellAside } from "@/components/ShellAside";
import { Presence } from "../tutor/Presence";
import { ArtifactWindow } from "./ArtifactWindow";

export const CHAT_COURSE_COPY = {
  placeholder: (code: string) => `Start a session in ${code}. What are you working on?`,
  prepare: (title: string) => `Prepare for ${title}`,
  weakest: (name: string) => `Start with my weakest: ${name}`,
  goOver: (file: string) => `Go over ${file.replace(/\.[a-z0-9]+$/i, "")}`,
  review: "Review what’s due",
  helpPrepare: (title: string) => `Help me prepare for ${title}`,
  sessions: "Sessions",
  noSessions: (code: string) => `No sessions in ${code} yet. Type above to start the first one.`,
  artifacts: "Artifacts",
  allArtifacts: "All artifacts",
  noArtifacts: "Flashcards, notes, study guides and practice for this course show up here.",
  where: "Where you are",
  whereNone: "Concepts appear here as you learn.",
  materials: "Materials",
  upload: "Upload",
  noMaterials: "No material yet.",
};

/** How many sessions and materials the page shows; the rest are in the sidebar
 *  and the artifacts pane. The artifact tiles are one row: as many as fit
 *  (useTileRow), with "All artifacts" for the rest. */
const SESSIONS = 6;
const MATERIALS = 6;

type Material = { id: string; file_name: string; category?: string | null; page_count?: number | null;
  summary?: string | null; concept_notes?: { name: string; description?: string | null }[] | null };

/** A material's right-hand meta (design "14 slides"): its counted pages, as
 *  slides for a slide deck; nothing when the count is unknown. */
export function materialMeta(m: Material): string | null {
  return materialCount({ category: m.category ?? null, pages: m.page_count });
}
type Start = { id: string; label: string; go: () => void };

/** The design's starts under the box: the next exam, the weakest concept, the
 *  course's first material that is not its syllabus, and what is due. */
function courseStarts({ prep, next, weakest, material, review, onStartGoal, onType, onLearn, openMaterial, go }: {
  prep: ReturnType<typeof usePrepare>;
  next: { title: string } | null;
  weakest: { id: string; name: string } | null;
  material: Material | null;
  review: string | null;
  onStartGoal: (topic: string, goal: LoopGoal) => void;
  onType: (text: string) => void;
  onLearn: (concept: { id: string; name: string }) => void;
  openMaterial: (id: string) => void;
  go: (href: string) => void;
}): Start[] {
  const prepare: Start | null = prep ? { id: "prepare", label: CHAT_COURSE_COPY.prepare(prep.title), go: () => onStartGoal(prep.plan.topic, prep.plan.goal) }
    : next ? { id: "prepare", label: CHAT_COURSE_COPY.prepare(next.title), go: () => onType(CHAT_COURSE_COPY.helpPrepare(next.title)) } : null;
  return [
    prepare,
    weakest ? { id: "concept", label: CHAT_COURSE_COPY.weakest(weakest.name), go: () => onLearn(weakest) } : null,
    material ? { id: "material", label: CHAT_COURSE_COPY.goOver(material.file_name), go: () => openMaterial(material.id) } : null,
    review ? { id: "review", label: CHAT_COURSE_COPY.review, go: () => go(review) } : null,
  ].filter((s): s is Start => s !== null);
}

export function ChatCourse({
  course, color, sessions, concepts, materials, dueCount, dueHref, libraryHref, busy, onShowSide,
  onRetrySessions, onRetryMaterials, onRetryConcepts, onOpen, onLearn, onStartGoal, onType,
}: {
  course: EnrolledCourse;
  /** The course's dot colour, as the sidebar paints it. */
  color: string;
  sessions: TutorSessionRow[];
  concepts: GraphNode[];
  materials: Material[] | null;
  dueCount: number | null;
  /** Where "Review what's due" goes; null when the Study hub is hidden. */
  dueHref: string | null;
  libraryHref: string | null;
  busy: boolean;
  /** Shows the hidden sidebar ("Show sessions", in the page's top-left corner); null while it is shown. */
  onShowSide: (() => void) | null;
  onRetrySessions?: (() => void) | null;
  onRetryMaterials?: (() => void) | null;
  onRetryConcepts?: (() => void) | null;
  onOpen: (row: TutorSessionRow) => void;
  onLearn: (concept: { id: string; name: string }) => void;
  onStartGoal: (topic: string, goal: LoopGoal) => void;
  /** What the student typed: starts a session named for it. */
  onType: (text: string) => void;
}) {
  const { userId } = useUser();
  const router = useRouter();
  const courseId = course.course_id;
  const code = course.course_code || course.course_name;
  const [pane, setPane] = useState<{ openId: string | null } | null>(null);
  const aside = useShellAside();
  const ladder = concepts.some(carriesSkill);
  const where = whereYouAre(concepts);
  const weakest = weakestStarted(concepts);
  const prep = usePrepare(courseId, concepts);
  const upcoming = useCourseUpcoming(courseId);
  const held = useCourseArtifacts(userId, courseId);
  const links = useArtifactLinks(courseId);
  const mats = materials ?? [];
  const artifacts: Artifact[] = [
    ...courseArtifactsOf(held.data, courseId),
    ...mats.map((m): Artifact => ({ kind: "material", id: `material:${m.id}`, title: m.file_name, category: m.category ?? null, pages: m.page_count ?? null,
      summary: m.summary ?? null, concepts: m.concept_notes ?? null })),
  ];
  const [attachRow, columns] = useTileRow<HTMLDivElement>();
  const tiles = varietyFirst(artifacts.filter((a) => a.kind !== "material"), columns);
  const word = (score: number | null) => tierWord(meterTier(score, ladder), ladder);
  const openMaterial = (id: string) => setPane({ openId: `material:${id}` });

  const paneProps = {
    artifacts, label: code, openId: pane?.openId ?? null, setOpenId: (id: string | null) => setPane({ openId: id }),
    onClose: () => setPane(null), userId, courseId, topics: where.map((c) => c.name), links, word,
    onConcept: (id: string) => { const c = concepts.find((n) => n.id === id); if (c) onLearn({ id: c.id, name: c.name }); },
    onStartMaterial: (title: string) => onType(title), failed: held.data?.failed,
    onMade: (_note: string, id?: string) => { held.refresh(); if (id) setPane({ openId: id }); },
  };
  // No window beside the page (top nav, phone): the artifact takes the page.
  if (pane && !aside) return <ArtifactPane {...paneProps} wide setWide={() => {}} canDock={false} />;

  const starts = courseStarts({
    prep, next: upcoming.items?.[0] ?? null, weakest, material: mats.find((m) => m.category !== "syllabus") ?? null, review: (dueCount ?? 0) > 0 ? dueHref : null,
    onStartGoal, onType, onLearn, openMaterial, go: (href) => router.push(href),
  });

  return (
    <>
    {/* An artifact opens in the artifacts window beside the page, which keeps the course page. */}
    <Presence show={!!pane && !!aside}><ArtifactWindow key="course-artifacts" {...paneProps} /></Presence>
    <div className="@container flex flex-col" data-testid="chat-course" data-course-id={courseId}>
      <CourseShowSessions onClick={onShowSide} />
      <CourseHead course={course} color={color} />
      <div className={cn("grid w-full grid-cols-1 items-start gap-5 pt-4 pb-10 @7xl:grid-cols-[minmax(0,1fr)_340px]", COURSE_GUTTER)}>
        <div ref={attachRow} className="flex min-w-0 flex-col gap-6">
          <div className="flex flex-col gap-2.5">
            <MessageBox placeholder={CHAT_COURSE_COPY.placeholder(code)} busy={busy} onSend={onType} testId="chat-home-box" />
            <Suggestions items={starts} disabled={busy} />
          </div>
          <CourseSection label={CHAT_COURSE_COPY.sessions} labelId="chat-course-sessions">
            {onRetrySessions ? <LoadFailed testId="chat-course-sessions-error" what="your past sessions" onRetry={onRetrySessions} />
              : sessions.length > 0 ? (
                <CourseRows>
                  {sessions.slice(0, SESSIONS).map((s) => (
                    <CourseRow key={s.id} name={sessionTitle(s, course)} sub={s.summaryLine} note={sessionDay(s.startedAt)} onClick={() => onOpen(s)}
                      testId={`chat-course-session-${s.id}`} />
                  ))}
                </CourseRows>
              ) : <CourseNote>{CHAT_COURSE_COPY.noSessions(code)}</CourseNote>}
          </CourseSection>
          <CourseSection label={CHAT_COURSE_COPY.artifacts} labelId="chat-course-artifacts"
            action={tiles.length > 0 && (
              <Button variant="link" className="whitespace-nowrap" onClick={() => setPane({ openId: null })} data-testid="chat-course-all-artifacts">
                {CHAT_COURSE_COPY.allArtifacts}
              </Button>
            )}>
            {tiles.length > 0 ? (
              <div className="grid gap-3" data-testid="chat-course-artifact-tiles"
                style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                {tiles.map((a) => <ArtifactTile key={a.id} a={a} onOpen={() => setPane({ openId: a.id })} />)}
              </div>
            ) : held.loading ? null : <CourseNote>{CHAT_COURSE_COPY.noArtifacts}</CourseNote>}
          </CourseSection>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <CourseCard label={CHAT_COURSE_COPY.where} labelId="chat-course-where">
            {onRetryConcepts ? <LoadFailed testId="chat-course-concepts-error" what="your concepts" onRetry={onRetryConcepts} />
              : where.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {where.map((c) => (
                    <ConceptTile key={c.id} name={c.name} score={c.score} ladder={ladder} onClick={() => onLearn({ id: c.id, name: c.name })}
                      testId={`chat-course-ready-${c.id}`} />
                  ))}
                </div>
              ) : <CourseNote>{CHAT_COURSE_COPY.whereNone}</CourseNote>}
          </CourseCard>
          <ComingUpCard upcoming={upcoming} onPrepare={(title) => onType(CHAT_COURSE_COPY.helpPrepare(title))} />
          <CourseCard label={CHAT_COURSE_COPY.materials} labelId="chat-course-materials"
            action={libraryHref && <Link href={libraryHref} className={CARD_LINK} data-testid="chat-course-upload">{CHAT_COURSE_COPY.upload}</Link>}>
            {onRetryMaterials ? <LoadFailed testId="chat-course-materials-error" what="this course's material" onRetry={onRetryMaterials} />
              : materials === null ? null : mats.length > 0 ? (
                <CourseRows>
                  {mats.slice(0, MATERIALS).map((m) => (
                    <CourseRow key={m.id} name={m.file_name} note={materialMeta(m)} onClick={() => openMaterial(m.id)} testId={`chat-course-material-${m.id}`} />
                  ))}
                </CourseRows>
              ) : <CourseNote>{CHAT_COURSE_COPY.noMaterials}</CourseNote>}
          </CourseCard>
        </div>
      </div>
    </div>
    </>
  );
}
