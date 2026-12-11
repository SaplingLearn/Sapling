/**
 * What the Study hub's green hero says, from what the hub has loaded: how
 * many of the selected exam's concepts are ready, the pace that gets the rest
 * there, what the exam-day forecast (`GET /api/study/{u}/readiness`, spec §13
 * A159) says would fade without study, and how "Do this next" words its
 * concept. Pure, so every sentence is testable on its own.
 *
 * Copy rule (owner, Tutor plans): nothing is "due" and a date is never a
 * countdown. The pace says how many concepts a day, never how many days.
 */
import type { PlannedConcept } from "@/lib/quiz/types";
import type { StudyReadiness } from "@/lib/studyApi";
import { BAND_DEVELOP_MAX } from "@/lib/levels";
import { roadmapStatusLine } from "./RoadmapParts";
import { STATUS_ORDER, daysTo, squaresOrder, stLabel, type Assessment, type Concept, type ReadyCount, type Status } from "./studyModel";

export { readyCount, type ReadyCount } from "./studyModel";

/** "3 of 7 concepts ready"; null with nothing to measure (the hero says so instead). */
export function readyTitle({ ready, total }: ReadyCount): string | null {
  if (total === 0) return null;
  return `${ready} of ${total} ${total === 1 ? "concept" : "concepts"} ready`;
}

/** The hero's segment bar, a mark per concept, most mastered first. */
export const segmentOrder = squaresOrder;

/** The bar's words, for assistive tech: "1 mastered, 2 learning, 1 not started". */
export function segmentLabel(concepts: Pick<Concept, "st" | "ladder">[]): string {
  const ladder = concepts.some(t => t.ladder);
  return STATUS_ORDER
    .map(st => ({ st, n: concepts.filter(t => t.st === st).length }))
    .filter(x => x.n > 0)
    .map(x => `${x.n} ${stLabel(x.st, ladder).toLowerCase()}`)
    .join(", ");
}

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number) => NUMBER_WORDS[n] ?? String(n);

/**
 * The pace that gets every concept of an exam still ahead ready by its date:
 * "About one concept a day gets you to all 7." With more days than concepts
 * left it is a concept every few days. Null with no exam, one already sat,
 * or nothing left to do (the title already says all are ready).
 */
export function paceLine(count: ReadyCount, exam: Pick<Assessment, "iso"> | null, today: Date): string | null {
  if (!exam || count.total === 0) return null;
  const days = daysTo(exam.iso, today);
  const left = count.total - count.ready;
  if (days < 0 || left <= 0) return null;
  const all = `gets you to all ${count.total}`;
  if (days <= 1) return `${left === 1 ? "One more concept" : `${inWords(left)} more concepts`} ${all}.`.replace(/^./, c => c.toUpperCase());
  const perDay = left / days;
  if (perDay > 1) {
    const n = Math.ceil(perDay);
    return `About ${inWords(n)} concepts a day ${all}.`;
  }
  const every = Math.floor(days / left);
  return every >= 2 ? `One concept every ${inWords(every)} days ${all}.` : `About one concept a day ${all}.`;
}

/**
 * How many of `ids` the forecast says would still be ready on the exam's day
 * with no more study: a concept whose exam-day skill is still proficient.
 * Null when the read has none of them (not read, failed, or another scope).
 */
export function forecastCount(readiness: StudyReadiness | null, ids: ReadonlySet<string>): ReadyCount | null {
  if (!readiness) return null;
  const own = readiness.concepts.filter(c => ids.has(c.node_id));
  if (own.length === 0) return null;
  const ready = own.filter(c => c.skill_on_exam_day != null && c.skill_on_exam_day >= BAND_DEVELOP_MAX).length;
  return { ready, total: own.length };
}

/** "If you stopped now, reviews would fade to about 2 of 7 by exam day."
 *  Only when something would fade: a forecast that loses nothing says nothing.
 *  Only over the same concepts: a forecast the read gave for some of them only
 *  is not compared with a count over all (3 of 3 is not fewer than 5 of 7). */
export function forecastLine(now: ReadyCount, forecast: ReadyCount | null): string | null {
  if (!forecast || forecast.total !== now.total || forecast.ready >= now.ready) return null;
  return `If you stopped now, reviews would fade to about ${forecast.ready} of ${forecast.total} by exam day.`;
}

/** This week's change, as a sentence for the whole course ("Up 4% this week."). */
export function trendLine(points: number): string | null {
  if (points === 0) return null;
  return `${points > 0 ? "Up" : "Down"} ${Math.abs(points)}% this week.`;
}

// ── Do this next ─────────────────────────────────────────────────────────────

const VERB: Record<Status, string> = {
  review: "Clear up",
  progress: "Keep going on",
  new: "Start",
  mastered: "Refresh",
};

/** "Clear up List Comprehensions": what to do with the concept, by its state. */
export const focusHeading = (concept: Pick<Concept, "st" | "name">): string => `${VERB[concept.st]} ${concept.name}`;

/** Why this concept: learner-next's reason when it names it, else its state. */
function reasonSentence(concept: Concept, planned: PlannedConcept | null): string | null {
  if (planned?.reason === "misconception" || (planned?.open_misconceptions ?? 0) > 0) {
    return "The same mistake on it keeps coming back.";
  }
  if (planned?.reason === "due") return "A review now keeps it from fading.";
  if (concept.gap) return concept.gap.split(". ")[0].replace(/\.?$/, ".");
  if (planned?.reason === "ready") return "What it builds on is in place.";
  return null;
}

/** "Struggling · 22%. The same mistake on it keeps coming back." */
export function focusReason(concept: Concept, planned: PlannedConcept | null): string {
  const why = reasonSentence(concept, planned);
  return why ? `${roadmapStatusLine(concept)}. ${why}` : `${roadmapStatusLine(concept)}.`;
}

/** The short reason for the selected-concept bar ("same mistake keeps coming back"). */
export function focusNote(concept: Concept, planned: PlannedConcept | null): string {
  const why = reasonSentence(concept, planned);
  return why ? `${roadmapStatusLine(concept)} · ${why.replace(/\.$/, "").replace(/^./, c => c.toLowerCase())}` : roadmapStatusLine(concept);
}
