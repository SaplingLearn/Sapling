"use client";
/**
 * The hub's study tools: Quiz and Flashcards side by side, the Study guide
 * under them at full width. This is the one place the hub lays the three out.
 *
 * Each box is worded by ./tiles/tilesModel.ts from what the hub has already
 * loaded (no new reads), and leaves through the hub's fade (`nav.leaveTo`).
 * Quiz is left out while `hide_quiz` hides it (#620), and Flashcards then
 * takes the row.
 *
 * Props:
 *   nav          the hub's tool nav (useToolNav): where each tool lives, and
 *                the fade the hub plays on its way there.
 *   quizShown    false while hide_quiz is on.
 *   courseId     the selected course.
 *   courseLabel  the course's short name ("CS101"), for the boxes' lines.
 *   topics       every concept of the course (the hub view's `topics`).
 *   scope        the selected exam's part of them; null: the whole course.
 *   exam         the selected exam; null: all concepts.
 *   records      the hub's records: quiz attempts and sessions, guides.
 *   cardCount    cards per concept name (the hub view's `cardCount`).
 *   learnerNext  learner-next, for the reviews due; null until it is read.
 *   today        the hub's "now".
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { StudyNext } from "@/lib/studyApi";
import type { Assessment, Concept, ExamScope } from "./studyModel";
import { GuideTile, ModeTile, cardsTile, guideTile, quizTile, tileLinks } from "./tiles";
import type { StudyRecords } from "./useStudyData";
import type { ToolNav } from "./useToolNav";

export interface StudyToolsProps {
  nav: Pick<ToolNav, "toolHome" | "cardsHref" | "leaveTo">;
  quizShown: boolean;
  courseId: string;
  courseLabel: string;
  topics: Concept[];
  scope: ExamScope | null;
  exam: Pick<Assessment, "id" | "title"> | null;
  records: Pick<StudyRecords, "attempts" | "quizSessions" | "guides">;
  cardCount: Map<string, number>;
  learnerNext: StudyNext | null;
  today: Date;
}

export function StudyTools(props: StudyToolsProps) {
  const { nav, quizShown, courseId, courseLabel, topics, scope, exam, records, cardCount, learnerNext, today } = props;
  const links = React.useMemo(() => tileLinks(nav, courseId), [nav, courseId]);
  const quiz = quizShown
    ? quizTile({ topics, scope, courseId, attempts: records.attempts, sessions: records.quizSessions, today, links })
    : null;
  const cards = cardsTile({ topics, scope, courseLabel, cardCount, learnerNext, links });
  const guide = guideTile({ guides: records.guides, courseId, exam, now: today, links });
  return (
    // Its own container: the two boxes sit side by side once IT is wide enough,
    // and so do the Study guide box's two halves (GuideTile).
    // `self-start`: as tall as the three boxes, not stretched to the concept
    // list beside it (the guide box would take up the stretch, its panel a tall
    // empty box with "Open guide" and the counts pushed below the fold).
    // data-testid: the Study tour points at it (components/tour/tours.ts).
    <section aria-label="Study tools" data-testid="study-tools" className="@container/tools flex min-w-0 flex-col gap-3 self-start">
      <div className={cn("grid gap-3", quiz && "@lg/tools:grid-cols-2")}>
        {quiz && <ModeTile {...quiz} onNavigate={nav.leaveTo} />}
        <ModeTile {...cards} onNavigate={nav.leaveTo} />
      </div>
      <GuideTile {...guide} onNavigate={nav.leaveTo} />
    </section>
  );
}
