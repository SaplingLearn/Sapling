"use client";
/**
 * Flashcards on the Study hub's "Or study your own way" picker (setup/types.ts
 * is the contract; the rules are setup/cardsModel.ts).
 *
 * The bar's line and Start read the course's concepts and cards from the
 * hub's own reads (the read cache: the graph and the term's flashcards, which
 * the hub loads anyway), so the bar adds no request. Start leaves for the
 * Flashcards page's starting link, which generates what is missing and opens
 * the review (flashcards/home/useStart.ts: progress, the crisis screen, the
 * integrity notice, a 429 that stops). The bar offers the order and how many
 * new cards a concept with none gets; a described or hand pick of concepts
 * and the saved sets are More options' (CardsSetupDialog). Neither offers
 * reviewing only the cards waiting for review (owner 2026-12-11).
 */
import React from "react";
import { ListOrdered, Shuffle } from "lucide-react";
import type { EnrolledCourse } from "@/lib/api";
import { peekCached } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { ChecklistTopic } from "@/lib/topicChecklistApi";
import { readActiveSemester } from "@/lib/useActiveSemester";
import { categoriesFromChecklist } from "../studyModel";
import { PER_CONCEPT, type Card, type PerConcept } from "../../flashcards/home/flashcardsModel";
import { CardsSetupDialog } from "./CardsSetupDialog";
import {
  CARDS_DEFAULTS,
  cardsSummary,
  cardsData,
  cardsStartFor,
  cardsStartLabel,
  normalizeCards,
  type CardsData,
  type CardsSettings,
} from "./cardsModel";
import type { StudyToolSetup, ToolContext, ToolRows, ToolStart } from "./types";

export type { CardsSettings } from "./cardsModel";

type Graph = { nodes?: unknown[]; edges?: unknown[] };

let last: { inputs: unknown[]; data: CardsData } | null = null;

/** The hub's reads for this course, as the setup reads them; null until the
 *  graph and the cards are in. One entry is kept, so the bar's re-renders do
 *  not rebuild the map. */
export function peekCardsData(ctx: Pick<ToolContext, "userId" | "courseId">, custom: string[] = []): CardsData | null {
  if (typeof window === "undefined" || !ctx.userId || !ctx.courseId) return null;
  const semester = readActiveSemester();
  const graph = peekCached<Graph>(reads.graph(ctx.userId, semester).key);
  const cards = peekCached<{ flashcards?: Card[] }>(reads.flashcards(ctx.userId, semester).key);
  if (!graph || !cards) return null;
  const courses = peekCached<{ courses?: EnrolledCourse[] }>(reads.courses(ctx.userId).key);
  const outline = peekCached<{ topics?: ChecklistTopic[] }>(reads.topicChecklist(ctx.userId, ctx.courseId, semester).key);
  const today = new Date();
  const inputs = [graph, cards, courses, outline, ctx.courseId, custom.join("\u0000"), today.toDateString()];
  if (last && last.inputs.every((x, i) => x === inputs[i])) return last.data;
  const data = cardsData({
    nodes: graph.nodes ?? [],
    edges: graph.edges ?? [],
    cards: cards.flashcards ?? [],
    courseId: ctx.courseId,
    courseName: courses?.courses?.find(c => c.course_id === ctx.courseId)?.course_name,
    custom,
    now: today,
    categories: outline?.topics ? categoriesFromChecklist(outline.topics) : undefined,
  });
  last = { inputs, data };
  return data;
}

/** Start: the Flashcards page's starting link, or the reason it would open on
 *  nothing (shown under the bar). A changed pick clears the reason. */
function useCardsStart(settings: CardsSettings, ctx: ToolContext): ToolStart {
  const pickKey = `${ctx.courseId}|${ctx.scopeConceptIds.join(",")}|${JSON.stringify(settings)}`;
  const [error, setError] = React.useState<{ key: string; text: string } | null>(null);
  const live = React.useRef({ settings, ctx, pickKey });
  React.useEffect(() => { live.current = { settings, ctx, pickKey }; });
  const start = React.useCallback(() => {
    const { settings: s, ctx: c, pickKey: key } = live.current;
    const outcome = cardsStartFor(s, c, peekCardsData(c, s.custom));
    if ("error" in outcome) { setError({ key, text: outcome.error }); return; }
    setError(null);
    c.onNavigate(outcome.href);
  }, []);
  return { start, busy: false, error: error && error.key === pickKey ? error.text : null };
}

/** Order over New cards. Neither needs a read, so they are always there. */
export function cardsRows(settings: CardsSettings): ToolRows<CardsSettings> {
  return {
    first: {
      kind: "choice",
      key: "order",
      label: "Order",
      choices: [
        { key: "shuffled", label: "Shuffled", sub: "Mixed across concepts", icon: Shuffle },
        { key: "ordered", label: "In order", sub: "One concept at a time", icon: ListOrdered },
      ],
      value: settings.shuffle ? "shuffled" : "ordered",
      pick: (s, choice) => ({ ...s, shuffle: choice === "shuffled" }),
    },
    second: [{
      kind: "choice",
      key: "new",
      label: "New cards for a concept with none",
      choices: PER_CONCEPT.map(n => ({ key: String(n), label: String(n), sub: "cards" })),
      value: String(settings.perConcept),
      pick: (s, choice) => ({ ...s, perConcept: Number(choice) as PerConcept }),
    }],
  };
}

export const cardsSetup: StudyToolSetup<CardsSettings> = {
  id: "cards",
  title: "Flashcards",
  purpose: "Quick recall, spaced out",
  defaults: () => ({ ...CARDS_DEFAULTS }),
  normalize: saved => normalizeCards(saved),
  rows: settings => cardsRows(settings),
  summary: (settings, ctx) => cardsSummary(settings, ctx, peekCardsData(ctx, settings.custom)),
  startLabel: () => cardsStartLabel(),
  useStart: useCardsStart,
  Dialog: CardsSetupDialog,
};
