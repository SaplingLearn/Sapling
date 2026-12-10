"use client";
// The course's artifacts that live elsewhere in the app. Each is the REAL
// feature mounted in the pane, never a lookalike: a deck opens the Flashcards
// review (its ratings are Flashcards' own), a guide opens the Study reader
// (the same read marks and check answers), practice runs a real quiz
// (PracticeRun.tsx). Notes and the mistake log are drawn here.
import React from "react";
import Link from "next/link";
import type { Components } from "react-markdown";
import { Icon } from "@/components/Icon";
import { plural } from "@/lib/plural";
import { GuideReader } from "@/components/studyGuide/reader/GuideReader";
import { Markdown } from "@/components/studyGuide/reader/Markdown";
import { HUE } from "./Thumb";
import type { Artifact } from "./model";
import s from "./StudyViews.module.css";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

/** A study guide in the Study reader, embedded, loaded by its id. `onAsk`
 *  (a session's pane): the guide's "Ask tutor" asks in this chat. */
export function GuideView({ a, href, onAsk }: { a: Of<"guide">; href: string | null; onAsk?: (text: string) => void }) {
  return (
    <div data-testid="artifact-guide">
      <GuideReader guideId={a.guideId} embedded={{ href, onAsk }} />
    </div>
  );
}

/** Where a miss was made, as the log's head says it. */
const MISS_SOURCE: Record<string, string> = { quiz: "from Quiz", tutor: "from a tutor session", session: "this session" };

export const NOTES_COPY = {
  kind: "Note",
  updated: (date: string) => `Updated ${date}`,
  lead: "In short",
  open: "Open in Notetaker",
  empty: "Nothing written in this note yet.",
};

/** "Nov 28" (with the year when it is not this one); the raw value if it is not a date. */
function shortDate(iso: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year });
}

/** A note's Markdown in the reader's type. The note's title is the page's
 *  heading, so the body's own headings sit a level under it. */
const NOTE_COMPONENTS: Components = {
  p: ({ children }) => <p className={s.paragraph}>{children}</p>,
  ul: ({ children }) => <ul className={s.list}>{children}</ul>,
  ol: ({ children }) => <ol className={s.list}>{children}</ol>,
  pre: ({ children }) => <pre className={s.code}>{children}</pre>,
  h1: ({ children }) => <h4 className={s.sectionHead}>{children}</h4>,
  h2: ({ children }) => <h4 className={s.sectionHead}>{children}</h4>,
  h3: ({ children }) => <h5 className={s.subHead}>{children}</h5>,
  h4: ({ children }) => <h5 className={s.subHead}>{children}</h5>,
  h5: ({ children }) => <h6 className={s.subHead}>{children}</h6>,
  h6: ({ children }) => <h6 className={s.subHead}>{children}</h6>,
};
const LEAD_COMPONENTS: Components = { p: ({ children }) => <p>{children}</p> };

const hue = (kind: Artifact["kind"]) => ({ "--hue": HUE[kind] }) as React.CSSProperties;

/** A note as the study guide reads: its title, the summary as its takeaway,
 *  then the body's Markdown as prose, with one link out to the Notetaker
 *  (`href`; null while the Notetaker is hidden). */
export function NotesView({ a, href }: { a: Of<"notes">; href: string | null }) {
  const updated = shortDate(a.updatedAt);
  const titleId = `artifact-notes-title-${a.id}`;
  return (
    <article className={s.view} style={hue("notes")} aria-labelledby={titleId} data-testid="artifact-notes">
      <header className={s.head}>
        <div className={s.headBar}>
          <span className={s.eyebrow}>{updated ? `${NOTES_COPY.kind} · ${NOTES_COPY.updated(updated)}` : NOTES_COPY.kind}</span>
          {href && (
            <Link href={href} className="btn btn--sm" data-testid="artifact-notes-open">
              {NOTES_COPY.open}
            </Link>
          )}
        </div>
        <h3 id={titleId} className={`h-serif ${s.title}`}>{a.title}</h3>
      </header>
      {a.summary && (
        <section aria-label={NOTES_COPY.lead} className={s.lead} data-testid="artifact-notes-summary">
          <span className="label-micro">{NOTES_COPY.lead}</span>
          <div className={s.leadText}><Markdown components={LEAD_COMPONENTS}>{a.summary}</Markdown></div>
        </section>
      )}
      {a.body.trim() ? (
        <div className={s.body} data-testid="artifact-notes-body"><Markdown components={NOTE_COMPONENTS}>{a.body}</Markdown></div>
      ) : (
        <p className={s.empty}>{NOTES_COPY.empty}</p>
      )}
    </article>
  );
}

type Miss = Of<"mistakes">["items"][number];

export const MISTAKES_COPY = {
  label: "Mistake log",
  count: (misses: number, concepts: number) => `${plural(misses, "miss", "misses")} across ${plural(concepts, "concept")}`,
  deck: "Each one: what you said, the right answer, and why.",
  none: "Nothing missed yet.",
  noneDeck: "When you get a quiz question wrong, it lands here with the right answer and why.",
  filter: "Show misses on",
  all: "All",
  yours: "You said",
  right: "Right answer",
  why: "Why",
};

/** The misses by concept: the concept missed most first, each in the log's order. */
export function groupMisses(items: Miss[]): { concept: string; items: Miss[] }[] {
  const groups = new Map<string, Miss[]>();
  for (const m of items) groups.set(m.concept, [...(groups.get(m.concept) ?? []), m]);
  return [...groups].map(([concept, list]) => ({ concept, items: list })).sort((x, y) => y.items.length - x.items.length);
}

/** "C. A base case." and "A base case" say the same thing: a why that only
 *  repeats the right answer adds nothing under it. */
const bare = (t: string) => t.trim().replace(/^[A-Z][.)]\s+/, "").replace(/[.\s]+$/, "").toLowerCase();
const whyOf = (m: Miss) => (m.why && bare(m.why) !== bare(m.right) ? m.why : null);

function MissItem({ m, concept }: { m: Miss; concept: boolean }) {
  const why = whyOf(m);
  const rest = [m.when, m.source ? MISS_SOURCE[m.source] : null].filter(Boolean).join(" · ");
  return (
    <li className={s.miss} data-testid={`artifact-mistake-${m.id}`}>
      <p className={s.question}>{m.question}</p>
      <dl className={s.answers}>
        <div className={`${s.answer} ${s.yours}`}>
          <dt><Icon name="close" size={13} />{MISTAKES_COPY.yours}<span className="sr-only">: </span></dt>
          <dd>{m.yours}</dd>
        </div>
        <div className={`${s.answer} ${s.right}`}>
          <dt><Icon name="check" size={13} />{MISTAKES_COPY.right}<span className="sr-only">: </span></dt>
          <dd>{m.right}</dd>
        </div>
      </dl>
      {why && <p className={s.why}><span className={s.whyLabel}>{MISTAKES_COPY.why}<span className="sr-only">: </span></span>{why}</p>}
      {(concept || rest) && (
        <p className={s.meta}>
          {concept && <span className={s.concept}>{m.concept}</span>}
          {concept && rest ? ` · ${rest}` : rest}
        </p>
      )}
    </li>
  );
}

function ConceptFilter({ groups, total, value, onChange }: {
  groups: { concept: string; items: Miss[] }[]; total: number; value: string | null; onChange: (c: string | null) => void;
}) {
  const options: [string | null, string, number][] = [[null, MISTAKES_COPY.all, total], ...groups.map((g): [string, string, number] => [g.concept, g.concept, g.items.length])];
  return (
    <div role="group" aria-label={MISTAKES_COPY.filter} className={s.filters} data-testid="artifact-mistakes-filter">
      {options.map(([key, label, n]) => (
        <button key={key ?? "*"} type="button" className={s.filter} aria-pressed={value === key} onClick={() => onChange(key)}
          data-testid={key == null ? "artifact-mistakes-filter-all" : `artifact-mistakes-filter-${key}`}>
          <span>{label}</span><span className={s.filterCount}>{n}</span>
        </button>
      ))}
    </div>
  );
}

/** The quiz's wrong answers, one card each, grouped by concept and filterable by it. */
export function MistakesView({ a }: { a: Of<"mistakes"> }) {
  const [only, setOnly] = React.useState<string | null>(null);
  const groups = React.useMemo(() => groupMisses(a.items), [a.items]);
  const shown = only ? groups.filter((g) => g.concept === only) : groups;
  const empty = a.items.length === 0;
  return (
    <section className={s.view} style={hue("mistakes")} aria-labelledby={`artifact-mistakes-title-${a.id}`} data-testid="artifact-mistakes">
      <header className={s.head}>
        <span className={s.eyebrow}>{MISTAKES_COPY.label}</span>
        <h3 id={`artifact-mistakes-title-${a.id}`} className={`h-serif ${s.title}`}>
          {empty ? MISTAKES_COPY.none : MISTAKES_COPY.count(a.items.length, groups.length)}
        </h3>
        <p className={s.deck}>{empty ? MISTAKES_COPY.noneDeck : MISTAKES_COPY.deck}</p>
      </header>
      {groups.length > 1 && <ConceptFilter groups={groups} total={a.items.length} value={only} onChange={setOnly} />}
      {shown.map((g) => (
        <section key={g.concept} className={s.group} aria-label={g.concept} data-testid="artifact-mistakes-group">
          {groups.length > 1 && (
            <div className={s.groupHead}>
              <h4 className={s.groupTitle}>{g.concept}</h4>
              <span className={s.groupCount}>{plural(g.items.length, "miss", "misses")}</span>
            </div>
          )}
          <ol className={s.misses}>{g.items.map((m) => <MissItem key={m.id} m={m} concept={groups.length < 2} />)}</ol>
        </section>
      ))}
    </section>
  );
}

// The views live in their own files; re-exported here for existing imports.
export { FlashcardsView } from "./FlashcardsView";
