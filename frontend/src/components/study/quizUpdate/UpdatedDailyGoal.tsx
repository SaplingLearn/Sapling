"use client";
/**
 * The Daily goal card during the §8.6 update: today's minutes count from
 * before to after (the ring and the "Quiz" row follow), starting at 0.3s.
 *
 * `records.daily` already holds the day with this session in it, so the card
 * is handed the before figure first and the real read once the update is over.
 */

import React from "react";

import type { StudyDaily } from "@/lib/studyApi";
import { useCountTo } from "@/lib/quizV2/useCountTo";
import { DailyGoalCard } from "../DailyGoalCard";
import { useQuizUpdate } from "./QuizUpdateContext";
import type { HubUpdate } from "./useHubDelta";

type Props = { daily: StudyDaily | null; onSave: (minutes: number) => Promise<boolean> };

function Counting({ daily, onSave, update }: Props & { update: HubUpdate }) {
  const { before, after } = update.delta.minutes;
  const counted = useCountTo(update.step >= 1 ? after : before);
  const today = daily?.days.at(-1);
  if (!daily || !today || update.finished) return <DailyGoalCard daily={daily} onSave={onSave} />;
  // The quiz row carries the difference: the update is what the quiz added.
  const minutes = counted;
  const quiz = Math.max(0, today.quiz - (today.minutes - minutes));
  const days = [...daily.days.slice(0, -1), { ...today, minutes, quiz }];
  return <DailyGoalCard daily={{ ...daily, days }} onSave={onSave} />;
}

export function UpdatedDailyGoal(props: Props) {
  const update = useQuizUpdate();
  if (!update) return <DailyGoalCard {...props} />;
  return <Counting {...props} update={update} />;
}
