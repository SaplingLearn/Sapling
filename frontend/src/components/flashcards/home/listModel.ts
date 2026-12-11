/**
 * Pure derivations behind the Flashcards LIST page (FlashcardsList.tsx): the
 * green "due now" block, the "Cards reviewed" chart and the "Your sets" rows.
 * Everything is read off data the page already has: the course's cards (with
 * their `due_at` and `last_reviewed_at`), the home model and the decks
 * (decksModel.ts).
 */
import { plural } from "@/lib/plural";
import type { Deck } from "./decksModel";
import { summarize, uniqueNames, type Card, type CardIndex, type HomeModel } from "./flashcardsModel";

// ── the due block ────────────────────────────────────────────────────────────

/**
 * Minutes one card takes to review: the Study page's daily-minutes estimate
 * counts a reviewed card as half a minute (backend services/study/daily.py
 * `CARD_MIN`), so the two say the same thing about the same cards.
 */
export const CARD_MINUTES = 0.5;

/** About how long reviewing `cards` takes, in whole minutes (at least 1). */
export const reviewMinutes = (cards: number): number => Math.max(1, Math.ceil(cards * CARD_MINUTES));

export interface DueSummary {
  /** Cards due now (0 when due dates are not tracked). */
  count: number;
  minutes: number;
  /** The due cards' concepts, in the server's review order. */
  concepts: string[];
}

export function dueSummary(model: Pick<HomeModel, "dueCards">): DueSummary {
  const count = model.dueCards.length;
  return {
    count,
    minutes: count ? reviewMinutes(count) : 0,
    concepts: uniqueNames(model.dueCards.map(c => c.topic ?? "")),
  };
}

/** The block's title. */
export const dueTitle = (due: DueSummary): string =>
  (due.count ? `${plural(due.count, "card")} to review` : "Nothing due");

/** The block's one sentence: how long, and from what; or why nothing is due. */
export function dueSentence(input: {
  due: DueSummary;
  /** Due dates are tracked (some card carries one). */
  showDue: boolean;
  /** The course's cards. */
  cards: number;
  /** What the due cards are part of: the "All of <course>" deck's name. */
  from: string;
}): string {
  const { due, showDue, cards, from } = input;
  if (due.count) return `About ${plural(due.minutes, "minute")}, from ${from}.`;
  if (!cards) return "No cards yet. Make some from your course material to start.";
  if (!showDue) return "Cards are scheduled once you rate them in a review.";
  return "Every card is up to date. Practice any time.";
}

// ── the chart ────────────────────────────────────────────────────────────────

export interface ReviewedDay {
  /** Local calendar day, YYYY-MM-DD. */
  key: string;
  /** "Fri" */
  label: string;
  /** "Friday" */
  long: string;
  /** Cards whose latest review was on this day. */
  count: number;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** A date's LOCAL calendar day, YYYY-MM-DD. */
export const localDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * The last seven local days, oldest first and ending today, with how many of
 * `cards` were last reviewed on each. A card keeps only its latest review
 * (`last_reviewed_at`), so a card reviewed on two days counts on the later
 * one: the week's total is exactly the cards reviewed in it, and an earlier
 * day can under-count (the Study page's daily minutes read it the same way).
 */
export function reviewedWeek(cards: Pick<Card, "last_reviewed_at">[], today: Date): ReviewedDay[] {
  const days: ReviewedDay[] = [];
  for (let back = 6; back >= 0; back--) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    days.push({
      key: localDay(d),
      label: d.toLocaleDateString("en-US", { weekday: "short" }),
      long: d.toLocaleDateString("en-US", { weekday: "long" }),
      count: 0,
    });
  }
  const byKey = new Map(days.map(day => [day.key, day]));
  for (const card of cards) {
    if (!card.last_reviewed_at) continue;
    const at = new Date(card.last_reviewed_at);
    if (Number.isNaN(at.getTime())) continue;
    const day = byKey.get(localDay(at));
    if (day) day.count += 1;
  }
  return days;
}

/** The chart's footnote: the week's total, and how recent the last review is. */
export function reviewedFootnote(days: ReviewedDay[]): string {
  const total = days.reduce((n, d) => n + d.count, 0);
  if (!total) return "None reviewed this week";
  const last = days.length - 1;
  let at = last;
  while (at >= 0 && !days[at].count) at--;
  const since = at === last
    ? `${days[last].count} today`
    : at === last - 1 ? "none today" : `none since ${days[at].long}`;
  return `${total} reviewed this week · ${since}`;
}

// ── your sets ────────────────────────────────────────────────────────────────

export type SetSort = "recent" | "name" | "due";

export const SET_SORTS: { key: SetSort; label: string }[] = [
  { key: "recent", label: "Most recent" },
  { key: "name", label: "Name" },
  { key: "due", label: "Most due" },
];

export const sortLabel = (sort: SetSort): string => SET_SORTS.find(s => s.key === sort)?.label ?? SET_SORTS[0].label;

export interface SetRowModel {
  deck: Deck;
  /** "Everything", the set's exam, or "Your set". */
  kind: string;
  concepts: number;
  /** Its cards due now (0 when due dates are not tracked). */
  due: number;
}

/** When a saved set last changed: what "Most recent" sorts by. */
const changedAt = (deck: Deck): string => deck.set?.updated_at || deck.set?.created_at || "";

/**
 * The list's rows: "All of <course>" first (it is the course itself), then the
 * saved sets in the chosen order. The "Due today" deck is not a row: the green
 * block above the list is how it is reviewed.
 */
export function setRows(decks: Deck[], index: CardIndex, sort: SetSort): SetRowModel[] {
  const rows = decks
    .filter(deck => deck.kind !== "due")
    .map(deck => ({
      deck,
      kind: deck.kind === "all" ? "Everything" : deck.tag ?? "Your set",
      concepts: deck.names.length,
      due: index.showDue ? summarize(deck.names, index, true).cards : 0,
    }));
  const all = rows.filter(r => r.deck.kind === "all");
  const sets = rows.filter(r => r.deck.kind !== "all");
  const byName = (a: SetRowModel, b: SetRowModel) => a.deck.name.localeCompare(b.deck.name);
  const byRecent = (a: SetRowModel, b: SetRowModel) => changedAt(b.deck).localeCompare(changedAt(a.deck));
  sets.sort(sort === "name" ? byName : sort === "due" ? (a, b) => b.due - a.due || byRecent(a, b) : byRecent);
  return [...all, ...sets];
}
