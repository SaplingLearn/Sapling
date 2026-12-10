"use client";

/**
 * Quiz home's right column: "Choose a topic" — the course pills and the
 * search over every concept on the tree (`TopicList`).
 */

import React from "react";
import { Pill } from "@/components/Pill";
import { SearchField } from "@/components/ui/SearchField";
import { colorFor } from "@/lib/quiz/proposals";
import type { QuizHome as QuizHomeData } from "@/lib/quiz/useQuizHome";
import { TopicList, type TopicListProps } from "./TopicList";

interface CoursePillsProps {
  byCourse: QuizHomeData["byCourse"];
  courseFilter: string;
  onCourse: (courseId: string) => void;
}

function CoursePills({ byCourse, courseFilter, onCourse }: CoursePillsProps) {
  return (
    <div className="quiz-home__courses" role="group" aria-label="Show concepts from">
      <Pill
        size="md"
        active={courseFilter === "all"}
        onClick={() => onCourse("all")}
        testId="quiz-course-all"
      >
        All
      </Pill>
      {byCourse.map(({ course, nodes }) => (
        <Pill
          size="md"
          key={course.course_id}
          active={courseFilter === course.course_id}
          onClick={() => onCourse(course.course_id)}
          testId={`quiz-course-${course.course_id}`}
          icon={
            <span
              className="quiz-home__course-dot"
              style={{ "--quiz-home-course-tint": colorFor(nodes[0], course) } as React.CSSProperties}
              aria-hidden
            />
          }
        >
          {course.course_code}
        </Pill>
      ))}
    </div>
  );
}

interface TopicSearchProps {
  topicQuery: string;
  onQuery: (query: string) => void;
}

/* Right of the pills: shrinks to 160px before the toolbar wraps, and on its
   own line stays 240px wide. */
function TopicSearch({ topicQuery, onQuery }: TopicSearchProps) {
  return (
    <SearchField
      size="sm"
      className="flex-[1_1_160px] min-w-[160px] max-w-[240px] ml-auto"
      testid="quiz-topic-search"
      placeholder="Search concepts"
      label="Search your concepts"
      value={topicQuery}
      onChange={onQuery}
    />
  );
}

export interface TopicsColumnProps extends CoursePillsProps, TopicSearchProps {
  topicGroups: TopicListProps["groups"];
  emptyTopics: string;
  onPick: TopicListProps["onPick"];
  onIntent: TopicListProps["onIntent"];
  returnedId: string | null;
  planOf?: TopicListProps["planOf"];
}

export function TopicsColumn({
  byCourse,
  courseFilter,
  onCourse,
  topicQuery,
  onQuery,
  topicGroups,
  emptyTopics,
  onPick,
  onIntent,
  returnedId,
  planOf,
}: TopicsColumnProps) {
  return (
    <section className="quiz-home__topics-col" aria-label="Choose a topic">
      {/* One row of controls over the list: the course pills on the left (only
          when there is more than one course to choose between), the search on
          the right, centred on one line. */}
      <div className="quiz-home__toolbar">
        {byCourse.length > 1 && (
          <CoursePills byCourse={byCourse} courseFilter={courseFilter} onCourse={onCourse} />
        )}
        <TopicSearch topicQuery={topicQuery} onQuery={onQuery} />
      </div>
      {/* Capped to the proposal's height and scrolled inside (`home.css`). */}
      <div className="quiz-home__topics-scroll">
        {topicGroups.length > 0 ? (
          <TopicList
            groups={topicGroups}
            onPick={onPick}
            onIntent={onIntent}
            returnedId={returnedId}
            planOf={planOf}
          />
        ) : (
          <p className="quiz-home__topics-empty" data-testid="quiz-topic-search-empty">
            {emptyTopics}
          </p>
        )}
      </div>
    </section>
  );
}
