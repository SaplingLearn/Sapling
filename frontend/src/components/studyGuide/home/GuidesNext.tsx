"use client";
/**
 * The Study guides page's green block (the shell's `NextAction`, split): on
 * the left the guide to make next, for the course's next exam that has none
 * (or the whole course), with "Make a guide" (the New study guide dialog on
 * that exam) and "Choose what it covers" (the dialog on the course, nothing
 * else chosen); on the right the concepts it would start with, weakest first,
 * each with its level and mastery. The rules are ./guideOfferModel.ts.
 */
import React from "react";

import { roadmapStatusLine } from "../../study/RoadmapParts";
import { NextAction } from "../../study/shell";
import { fmtDow, ring, type Concept } from "../../study/studyModel";
import { restText, type GuideOffer } from "./guideOfferModel";

const WEAKER = "the concepts you are weakest on";

/** What the block says for an offer. */
export function offerCopy(offer: Pick<GuideOffer, "exam" | "examsAhead">, courseLabel: string, today: Date) {
  if (offer.exam) {
    return {
      kicker: "Next guide · for your next exam",
      title: `${offer.exam.title} has no guide`,
      body: `Exam on ${fmtDow(offer.exam.iso, today)}. A guide gives the most room to ${WEAKER}.`,
    };
  }
  const whole = courseLabel ? `all of ${courseLabel}` : "the whole course";
  return {
    kicker: "Next guide · for the whole course",
    title: `A guide for ${whole}`,
    body: offer.examsAhead
      ? `Every exam ahead has a guide. One for the whole course gives the most room to ${WEAKER}.`
      : `No exam dates yet. A guide for the whole course gives the most room to ${WEAKER}.`,
  };
}

const MINI = { box: 16, r: 6.5, stroke: 2 } as const;

/** A concept's mastery as a small ring, white on the green. */
export function MiniRing({ m }: { m: number }) {
  const c = MINI.box / 2;
  return (
    <svg width={MINI.box} height={MINI.box} viewBox={`0 0 ${MINI.box} ${MINI.box}`} aria-hidden="true" className="shrink-0 -rotate-90">
      <circle cx={c} cy={c} r={MINI.r} fill="none" strokeWidth={MINI.stroke} className="stroke-sidenav-fg/45" />
      {m > 0 && (
        <circle cx={c} cy={c} r={MINI.r} fill="none" strokeWidth={MINI.stroke} strokeLinecap="round"
          strokeDasharray={ring(m, MINI.r)} className="stroke-sidenav-fg" />
      )}
    </svg>
  );
}

/** The right half: the concepts the guide would start with, and how many more it covers. */
function StartsWith({ offer }: { offer: GuideOffer }) {
  const id = React.useId();
  const more = restText(offer);
  return (
    <>
      <p id={id} className="m-0 text-sm">It would start with</p>
      <ul aria-labelledby={id} className="m-0 flex list-none flex-col gap-1.5 p-0">
        {offer.start.map((t: Concept) => (
          <li key={t.id} data-testid={`guides-next-concept-${t.id}`}
            className="flex h-8.5 min-w-0 items-center gap-2.5 rounded-md bg-sidenav-wash px-2.5">
            <MiniRing m={t.m} />
            <span className="min-w-0 flex-1 truncate text-md font-semibold" title={t.name}>{t.name}</span>
            <span className="shrink-0 text-sm">{roadmapStatusLine(t)}</span>
          </li>
        ))}
      </ul>
      {more && <p data-testid="guides-next-rest" className="m-0 text-sm">{more}</p>}
    </>
  );
}

export function GuidesNext({ offer, courseLabel, today, onMake, onChoose }: {
  offer: GuideOffer;
  /** The course's short name ("CS 111"). */
  courseLabel: string;
  today: Date;
  /** Opens the dialog on the offered exam (or the whole course). */
  onMake: () => void;
  /** Opens the dialog on the course, nothing else chosen. */
  onChoose: () => void;
}) {
  const copy = offerCopy(offer, courseLabel, today);
  return (
    <NextAction
      tool="guide"
      label="Your next study guide"
      testId="guides-next"
      kicker={copy.kicker}
      title={copy.title}
      body={copy.body}
      primary={{ label: "Make a guide", onClick: onMake, testId: "guides-next-make" }}
      secondary={{ label: "Choose what it covers", onClick: onChoose, testId: "guides-next-choose" }}
      aside={offer.start.length ? <StartsWith offer={offer} /> : undefined}
    />
  );
}
