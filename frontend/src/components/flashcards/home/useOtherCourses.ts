"use client";
/**
 * The Flashcards page's "Other courses": the student's saved sets in their
 * other courses this term, as the same cards this course's sets are.
 *
 * One read of its own (the sets of every course); the cards, the graph and
 * the dates are the page's reads, already in the read cache. Each course is
 * put through the page's own model, so a set says the same thing here as on
 * its own course's page. A read that fails leaves the section out.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { FlashcardSet } from "@/lib/flashcardSetsApi";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { conceptsForCourse } from "../../study/studyModel";
import { buildDecks, namesInSets } from "./decksModel";
import { examsForCourse, homeModel } from "./flashcardsModel";
import { setCards, type SetCardModel } from "./listModel";
import { courseLabel } from "./pageModel";
import type { CardsState } from "./useFlashcardsData";

/** A set of another course, with the course it is in. */
export interface OtherSet {
  card: SetCardModel;
  set: FlashcardSet;
  course: EnrolledCourse;
}

export function useOtherCourses(input: {
  userId: string;
  /** The page's course: its own sets are "Your sets". */
  courseId: string;
  /** The student's courses this term. */
  courses: EnrolledCourse[];
  semester: string;
  semesterReady: boolean;
  cards: Pick<CardsState, "cards" | "now">;
  today: Date;
}): OtherSet[] {
  const { userId, courseId, courses, semester, semesterReady, cards, today } = input;
  // Nothing to ask for with one course.
  const wanted = !!userId && !!courseId && courses.length > 1;
  const every = useRead(wanted ? reads.allFlashcardSets(userId) : null);
  const graph = useRead(wanted && semesterReady ? reads.graph(userId, semester) : null).data;
  const dates = useRead(wanted ? reads.allAssignments(userId) : null).data;
  const sets = every.data?.sets;
  return React.useMemo(() => {
    if (!sets) return [];
    return courses.filter(course => course.course_id !== courseId).flatMap(course => {
      const cid = course.course_id;
      const own = sets.filter(set => set.course_id === cid);
      if (!own.length) return [];
      const model = homeModel({
        cards: cards.cards,
        courseId: cid,
        courseName: course.course_name,
        concepts: conceptsForCourse(graph?.nodes ?? [], graph?.edges ?? [], cid, today),
        known: namesInSets(own),
        now: cards.now,
      });
      const decks = buildDecks({ sets: own, model, exams: examsForCourse(dates?.assignments ?? [], cid), courseLabel: courseLabel(course) });
      return setCards(decks, model).flatMap(card => (card.deck.set ? [{ card, set: card.deck.set, course }] : []));
    });
  }, [sets, courses, courseId, cards.cards, cards.now, graph, dates, today]);
}
