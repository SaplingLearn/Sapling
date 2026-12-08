"use client";
// FlashcardsView: split out of StudyViews.tsx so each artifact view has its own file (owner, 2026-12-01).
import type { Artifact } from "./model";
import React, { useState } from "react";
import { Review } from "@/components/flashcards/review/Review";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

const RATED = () => {};

/** A deck in the Flashcards review, embedded: rated, deleted and scheduled
 *  exactly as on the Flashcards page, with one link out to it. */
export function FlashcardsView({ a, href }: { a: Of<"flashcards">; href: string | null }) {
  const [deck, setDeck] = useState(a.cards);
  return (
    <div data-testid="artifact-flashcards">
      <Review deck={deck} accent="var(--c-rust)" fromHome={false} onRated={RATED}
        onDeleted={(id) => setDeck((d) => d.filter((c) => c.id !== id))} embedded={{ href }} />
    </div>
  );
}
