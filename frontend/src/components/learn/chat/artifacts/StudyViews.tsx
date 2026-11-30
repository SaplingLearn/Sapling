"use client";
// The course's artifacts that live elsewhere in the app: the student's own
// flashcards (rated here, counted in Flashcards), notes, study guides and quiz
// practice, and the mistake log. Each links to where it lives; none is a copy.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { RATING_OPTIONS, type Rated } from "@/components/flashcards/review/reviewModel";
import { Block, Body, Counter, LinkRow, NumberedRow, Readouts } from "./Block";
import { KIND, type Artifact } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

const RATED_BG: Record<Rated, string> = { easy: "bg-state-mastery", hard: "bg-state-progress", forgot: "bg-state-struggle" };
const RATE_BTN: Record<Rated, string> = {
  forgot: "bg-err-soft text-err hover:bg-[color-mix(in_srgb,var(--err)_14%,var(--err-soft))]",
  hard: "bg-warn-soft text-warn hover:bg-[color-mix(in_srgb,var(--warn)_14%,var(--warn-soft))]",
  easy: "bg-sap-100 text-brand-forest hover:bg-[color-mix(in_srgb,var(--brand-forest)_14%,var(--sap-100))]",
};

/** The Flashcards review's deck at pane width: a segment per card in its
 *  rating's colour, the card (topic chip, question or the tinted answer side),
 *  and Forgot / Hard / Easy, which rate the card where Flashcards keeps it. */
export function FlashcardsView({ a, onRate, href }: {
  a: Of<"flashcards">;
  onRate: (cardId: string, rating: 1 | 2 | 3) => Promise<unknown>;
  href: string | null;
}) {
  const [i, setI] = useState(0);
  const [back, setBack] = useState(false);
  const [rated, setRated] = useState<Record<string, Rated>>({});
  const [failed, setFailed] = useState(false);
  const left = a.cards.filter((c) => !rated[c.id]);
  const card = a.cards[i];
  const tally = (k: Rated) => a.cards.filter((c) => rated[c.id] === k).length;
  const rate = (n: 1 | 2 | 3, kind: Rated) => {
    if (!back || !card) return;
    setFailed(false);
    onRate(card.id, n).then(() => {
      const now = { ...rated, [card.id]: kind };
      setRated(now);
      // the next card not rated yet, after this one, else from the top
      const after = a.cards.findIndex((c, k) => k > i && !now[c.id]);
      setI(after >= 0 ? after : Math.max(0, a.cards.findIndex((c) => !now[c.id])));
      setBack(false);
    }, () => setFailed(true));
  };
  if (!card) return null;
  return (
    <div className="flex flex-col gap-3.5" data-testid="artifact-flashcards">
      <div>
        <div className="mb-2 flex items-center justify-between gap-3 text-sm text-text-muted">
          <span>Card {i + 1} of {a.cards.length}</span>
          <span className="inline-flex items-center gap-3">
            {(["easy", "hard", "forgot"] as Rated[]).map((k) => (
              <span key={k} className="inline-flex items-center gap-[5px] tabular-nums" title={k}>
                <i className={cn("size-2 rounded-full", RATED_BG[k])} />{tally(k)}
              </span>
            ))}
          </span>
        </div>
        <div className="flex gap-[3px] py-[3px]">
          {a.cards.map((c, k) => (
            <button key={c.id} type="button" aria-label={`Card ${k + 1}`} data-testid={`artifact-card-${k + 1}`} onClick={() => { setI(k); setBack(false); }}
              className={cn("h-1.5 min-w-0 flex-1 rounded-full transition-colors", rated[c.id] ? RATED_BG[rated[c.id]] : "bg-bg-soft",
                k === i && "outline-2 outline-offset-1 outline-brand-forest")} />
          ))}
        </div>
      </div>
      {left.length > 0 ? (
        <>
          <button type="button" onClick={() => setBack((b) => !b)} data-testid="artifact-card" aria-label={back ? "Show the question" : "Show the answer"}
            className={cn("flex min-h-[280px] w-full flex-col justify-center rounded-lg border p-7 text-left font-sans shadow-sm transition-colors",
              back ? "border-[color-mix(in_srgb,var(--sidenav-bg)_45%,transparent)] bg-[color-mix(in_srgb,var(--sidenav-bg)_14%,var(--bg-panel))]" : "border-border bg-bg-panel")}>
            <span className="mb-3.5 flex items-center justify-between gap-3">
              {card.topic && <span className="max-w-[65%] truncate rounded-full border border-[color-mix(in_srgb,var(--brand-forest)_40%,transparent)] bg-[color-mix(in_srgb,var(--brand-forest)_16%,var(--bg-panel))] px-2.5 py-[3px] text-xs font-semibold text-[color-mix(in_srgb,var(--brand-forest)_60%,var(--text))]">{card.topic}</span>}
            </span>
            <span className={cn("h-serif leading-[1.35] font-medium", back ? "text-[20px]" : "text-[24px]")}>{back ? card.back : card.front}</span>
            <span className="mt-[18px] text-xs text-text-muted">{back ? "Answer" : "Click to reveal"}</span>
          </button>
          <div className="grid grid-cols-3 gap-2">
            {RATING_OPTIONS.map((o) => (
              <button key={o.kind} type="button" aria-disabled={!back} onClick={() => rate(o.n, o.kind)} data-testid={`artifact-rate-${o.kind}`}
                className={cn("flex h-11 items-center justify-center rounded-md border border-transparent font-sans text-md font-semibold capitalize transition-colors",
                  RATE_BTN[o.kind], !back && "cursor-not-allowed opacity-45")}>{o.kind}</button>
            ))}
          </div>
          <span className="text-xs text-text-muted" role="status">{failed ? "That rating didn't save. Try again." : "Flip the card, then rate it."}</span>
        </>
      ) : (
        <div className="px-0 py-7 text-center text-text-muted">
          <h3 className="h-serif m-0 text-2xl text-text">Deck done.</h3>
          <p className="mt-2 mb-0 text-md">{tally("easy")} easy · {tally("hard")} hard · {tally("forgot")} forgot</p>
        </div>
      )}
      {href && (
        <LinkRow action={<a className="btn btn--sm whitespace-nowrap" href={href}>Open in Flashcards</a>}>
          These are your cards in Flashcards. A rating here counts there too.
        </LinkRow>
      )}
    </div>
  );
}

export function NotesView({ a, href }: { a: Of<"notes">; href: string }) {
  return (
    <Block tone={KIND.notes.tone} glyph={KIND.notes.glyph} label="Notes" testId="artifact-notes"
      footer={<><span>Edited {new Date(a.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span><a className="font-semibold text-brand-forest" href={href}>Open in Notes</a></>}>
      <Body>
        {a.summary && (
          <div className="flex flex-col gap-1 rounded-md border border-sap-200 bg-sap-50 px-4 py-3.5">
            <span className="label-micro font-bold text-sap-900">Summary</span>
            <p className="m-0 text-base leading-normal whitespace-pre-wrap">{a.summary}</p>
          </div>
        )}
        <p className="m-0 font-serif text-[16px] leading-[1.7] whitespace-pre-wrap">{a.body}</p>
      </Body>
    </Block>
  );
}

export function GuideView({ a, href }: { a: Of<"guide">; href: string }) {
  const g = a.guide;
  const tone: Record<string, string> = { mastered: "bg-state-mastery", learning: "bg-state-progress", struggling: "bg-state-struggle" };
  return (
    <article className="flex flex-col gap-4 font-serif" data-testid="artifact-guide">
      <div className="flex flex-wrap items-center gap-2 font-sans">
        <span className="chip chip--warn">AI generated</span>
        <span className="chip">{g.scope_label}</span>
        {g.new_materials > 0 && <span className="text-md text-text-muted">{g.new_materials} new {g.new_materials === 1 ? "lecture" : "lectures"} since it was made</span>}
      </div>
      {g.bars.length > 0 && (
        <div className="flex flex-col gap-2.5 rounded-md bg-bg-soft px-[18px] py-4 font-sans text-base">
          <strong>How this guide spends its space</strong>
          <div className="flex h-3 gap-[3px]">
            {g.bars.map((b) => <i key={b.title} title={b.title} className={cn("min-w-1 rounded-xs", tone[b.tier] ?? "bg-state-neutral")} style={{ flex: b.weight }} />)}
          </div>
          <ol className="m-0 flex list-none flex-col p-0 text-md">
            {g.bars.map((b, k) => (
              <li key={b.title} className="flex gap-3 border-b border-border py-2 last:border-b-0">
                <span className="w-5 text-text-muted">{String(k + 1).padStart(2, "0")}</span><span className="font-semibold">{b.title}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <LinkRow action={<a className="btn btn--sm whitespace-nowrap" href={href}>Open in Study guides</a>}>
        This is your guide in Study. Sections read and checks answered there count here too.
      </LinkRow>
    </article>
  );
}

export function PracticeView({ a, quizHref }: { a: Of<"practice">; quizHref: string | null }) {
  const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x * 100)}%`);
  const done = a.attempts.filter((t) => t.score != null && t.total);
  const right = done.reduce((s, t) => s + (t.score ?? 0), 0);
  const asked = done.reduce((s, t) => s + (t.total ?? 0), 0);
  return (
    <Block tone={KIND.practice.tone} glyph={KIND.practice.glyph} label="Practice" testId="artifact-practice"
      actions={asked > 0 ? undefined : <Counter>{a.attempts.length} {a.attempts.length === 1 ? "quiz" : "quizzes"}</Counter>}
      footer={quizHref ? <><span>Saved in your Quiz history.</span><a className="btn btn--sm" href={quizHref}>Practice in Quiz</a></> : undefined}>
      <Body>
        {asked > 0 && <Readouts items={[{ value: `${right}/${asked}`, note: "answered right" }, { value: done.length, note: "quizzes finished" }]} />}
      </Body>
      <ol className="m-0 flex list-none flex-col border-t border-border p-0">
        {a.attempts.map((t, k) => (
          <NumberedRow key={t.quiz_id} n={k + 1} tone={t.score != null && t.total && t.score / t.total >= 0.7 ? "accent" : "plain"}>
            <strong>{t.concept_name}</strong>
            <span className="text-text-dim">{t.score != null && t.total ? `${t.score} of ${t.total} right` : t.status === "in_progress" ? "Not finished" : "No score"}</span>
            {t.mastery_before != null && t.mastery_after != null && <span className="text-md text-text-muted">Skill {pct(t.mastery_before)} → {pct(t.mastery_after)}</span>}
          </NumberedRow>
        ))}
      </ol>
    </Block>
  );
}

export function SavedView({ a }: { a: Of<"saved"> }) {
  return (
    <Block tone={KIND.saved.tone} glyph={KIND.saved.glyph} label="Saved" testId="artifact-saved"
      footer={<span>Saved {new Date(a.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })} from a session</span>}>
      <Body>
        <p className="m-0 font-sans text-base leading-normal whitespace-pre-wrap">{a.content}</p>
      </Body>
    </Block>
  );
}

export function MistakesView({ a }: { a: Of<"mistakes"> }) {
  return (
    <Block tone={KIND.mistakes.tone} glyph={KIND.mistakes.glyph} label="Mistake log" title={`${a.items.length} ${a.items.length === 1 ? "miss" : "misses"}`} testId="artifact-mistakes">
      <ol className="m-0 flex list-none flex-col p-0">
        {a.items.map((m, k) => (
          <NumberedRow key={m.id} n={k + 1}>
            <strong>{m.question}</strong>
            <span className="text-text-dim">Right answer: {m.right}</span>
            <span className="text-md text-text-muted">You said: {m.yours}</span>
            {m.why && <span className="text-md text-text-muted">{m.why}</span>}
            <span className="text-md text-text-muted">{m.concept} · {m.when}</span>
          </NumberedRow>
        ))}
      </ol>
    </Block>
  );
}
