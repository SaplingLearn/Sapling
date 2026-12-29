/**
 * Pure derivations behind the Flashcards LIST page (FlashcardsList.tsx): the
 * green block (the cards due, the week's reviews) and the sets as cards.
 * Everything is read off data the page already has: the course's cards (with
 * their `due_at` and `last_reviewed_at`), the home model and the decks
 * (decksModel.ts).
 */
import { plural } from "@/lib/plural";
import type { Deck } from "./decksModel";
import type { Status } from "../../study/studyModel";
import {
  hasName,
  summarize,
  uniqueNames,
  type Card,
  type HomeModel,
  type MapColumn,
  type MapItem,
} from "./flashcardsModel";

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

// ── the week ────────────────────────────────────────────────────────────────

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

/** The week in a line: its total, and how recent the last review is. */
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

// ── the sets, as cards ───────────────────────────────────────────────────────

export type SetSort = "recent" | "name" | "due";

export const SET_SORTS: { key: SetSort; label: string }[] = [
  { key: "recent", label: "Most recent" },
  { key: "name", label: "Name" },
  { key: "due", label: "Most due" },
];

export interface SetCardModel {
  deck: Deck;
  concepts: number;
  /** Its cards due now (0 when due dates are not tracked). */
  due: number;
  /** Due dates are tracked: the card has a figure for them. */
  showDue: boolean;
  /** About how long all of its cards take (0 with none). */
  minutes: number;
  /** Its concepts by level, least ready first: the card's bar. */
  levels: { status: Status; count: number }[];
  /** The concept it needs most, or null when it holds none of the course's. */
  weakest: MapItem | null;
}

/** Least ready first: the order of the bar, and how "weakest" is decided. */
const LEVELS: Status[] = ["new", "review", "progress", "mastered"];

/** The course's concepts among `names`, as the map holds them. */
function conceptsOf(names: string[], columns: MapColumn[]): (MapItem & { status: Status })[] {
  return columns
    .flatMap(col => col.items)
    .filter((item): item is MapItem & { status: Status } => item.status !== null && hasName(names, item.name));
}

/** The concept to practise first: a started one with the least mastery, else
 *  one not started yet. */
function weakestOf(items: (MapItem & { status: Status })[]): MapItem | null {
  const rank = (item: MapItem) => (item.status === "new" ? 100 : item.m ?? 0);
  return items.reduce<MapItem | null>((least, item) => (least && rank(least) <= rank(item) ? least : item), null);
}

/** One card per deck. The "Due today" deck has none: the green block above
 *  the grid is how it is reviewed. */
export function setCards(decks: Deck[], model: Pick<HomeModel, "index" | "columns">): SetCardModel[] {
  return decks.filter(deck => deck.kind !== "due").map(deck => {
    const items = conceptsOf(deck.names, model.columns);
    return {
      deck,
      concepts: deck.names.length,
      due: summarize(deck.names, model.index, true).cards,
      showDue: model.index.showDue,
      minutes: deck.cards ? reviewMinutes(deck.cards) : 0,
      levels: LEVELS
        .map(status => ({ status, count: items.filter(item => item.status === status).length }))
        .filter(level => level.count > 0),
      weakest: weakestOf(items),
    };
  });
}

/** When a saved set last changed: its card's date, and what "Most recent" sorts by. */
export const changedAt = (deck: Deck): string => deck.set?.updated_at || deck.set?.created_at || "";

/** What the toolbar keeps: the cards whose set, exam, class or a concept of
 *  theirs has the query in it, and with `dueOnly` the ones with cards due. */
export function keepCards(cards: SetCardModel[], query: string, dueOnly: boolean): SetCardModel[] {
  const q = query.trim().toLowerCase();
  const has = (text: string | null) => !!text && text.toLowerCase().includes(q);
  return cards.filter(({ deck, due }) =>
    (!dueOnly || due > 0) && (!q || [deck.name, deck.tag, ...deck.names].some(has)));
}

/** A sorted copy. "All of <course>" stays first: it is the course itself. */
export function sortCards(cards: SetCardModel[], sort: SetSort): SetCardModel[] {
  const byRecent = (a: SetCardModel, b: SetCardModel) => changedAt(b.deck).localeCompare(changedAt(a.deck));
  const order: Record<SetSort, (a: SetCardModel, b: SetCardModel) => number> = {
    recent: byRecent,
    name: (a, b) => a.deck.name.localeCompare(b.deck.name),
    due: (a, b) => b.due - a.due || byRecent(a, b),
  };
  const everything = cards.filter(card => card.deck.kind === "all");
  return [...everything, ...cards.filter(card => card.deck.kind !== "all").sort(order[sort])];
}
