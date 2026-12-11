"use client";

/**
 * Your mastery: how the student stands on the concepts the page is pointing
 * at (the Start card's quiz, or the History row under the pointer).
 *
 * Drawn as the dashboard draws a course's mastery: the percent (0–99, never
 * 100: "all of it" is the Mastered badge's to say), and one bar split by
 * the ladder's four levels — Proficient, Developing, Getting started, Not
 * started — each segment as wide as its share of the concepts.
 */

import React from "react";

import { cn } from "@/lib/cn";
import { LEVEL_WORDS, type SkillLevel } from "@/lib/levels";

import { FIGURE, HomeCard, NOTE } from "./homeKit";
import type { MasterySummary } from "./launcherModel";

const TITLE = "Your mastery";

/** The bar's segments, highest level first, as the dashboard's course bars:
 *  one colour, fading down the ladder; Not started is the empty track. */
const SEGMENTS: { level: SkillLevel; fill: string }[] = [
  { level: "profic", fill: "bg-accent" },
  { level: "develop", fill: "bg-accent opacity-78" },
  { level: "novice", fill: "bg-accent opacity-55" },
  { level: "not_started", fill: "bg-bg-soft" },
];

export interface MasteryCardProps {
  summary: MasterySummary | null;
  className?: string;
}

export function MasteryCard({ summary, className }: MasteryCardProps) {
  return (
    <HomeCard title={TITLE} className={className} testid="quiz-v2-mastery-card">
      {summary ? (
        <>
          <p className={FIGURE} data-testid="quiz-v2-mastery-percent">
            {summary.percent}%
          </p>
          {/* Pinned to the card's foot, as the due card's button is, so the
              two cards' figures and last lines sit on shared lines. */}
          <div className="mt-auto flex flex-col gap-2">
            <LevelBar levels={summary.levels} percent={summary.percent} />
            <p className={cn(NOTE, "truncate")} data-testid="quiz-v2-mastery-line">
              {summary.line}
            </p>
          </div>
        </>
      ) : (
        <p className={NOTE}>No concepts to measure yet.</p>
      )}
    </HomeCard>
  );
}

function LevelBar({ levels, percent }: { levels: Record<SkillLevel, number>; percent: number }) {
  const total = SEGMENTS.reduce((sum, s) => sum + levels[s.level], 0);
  const words = SEGMENTS.filter((s) => levels[s.level] > 0).map((s) => `${LEVEL_WORDS[s.level]}: ${levels[s.level]}`);
  return (
    <div
      className="flex h-2 overflow-hidden rounded-full bg-bg-soft"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}%. ${words.join(", ")}`}
      aria-label={TITLE}
      title={words.join(" · ")}
      data-testid="quiz-v2-mastery-levels"
    >
      {total > 0 &&
        SEGMENTS.map(
          (s) =>
            levels[s.level] > 0 && (
              <div
                key={s.level}
                className={cn("h-full transition-[width] duration-(--dur-slow)", s.fill)}
                // Runtime: each segment's share of the concepts.
                style={{ width: `${(levels[s.level] / total) * 100}%` }}
                data-level={s.level}
              />
            ),
        )}
    </div>
  );
}
