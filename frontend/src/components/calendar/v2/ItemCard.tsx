"use client";
// What an opened calendar item shows, wherever it opens: the card beside a
// Month/Week/Semester item (ItemPopover) and the row an Agenda item expands
// into (`inline`). Viewing:
//
//   ■  Final Project Proposal                    G  ✎
//      Saturday, August 1, 2026 · 120 days ago
//   ◆  Exam
//   📓 CS101 · Intro to Programming
//      From your syllabus · On Google Calendar
//      Covers 4 concepts · 1 mastered   (the concepts, weakest first)
//                                       Study these
//
// One grid with a 20px leading column, so every line starts on the title's
// edge. G adds it to Google Calendar (when connected; a tick once it is
// there). Edit makes the same shape editable in place, as a calendar's quick
// edit: an underlined title, each row's value its own visible field; Delete
// bottom-left (two clicks), Cancel and Save bottom-right.
//
// Motion: between viewing and editing the height eases to the new content
// while the body crossfades; off under reduced motion.
import React from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { exportToGoogleCalendar, type EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { useFlag } from "@/context/FlagsContext";
import { plural } from "@/lib/plural";
import { TIER_COLOR, TIER_ORDER, type MasteryTier } from "@/lib/mastery";
import { flashcardsHref, studyGuideHref, studyHref } from "@/lib/toolHrefs";
import { Icon } from "@/components/Icon";
import { GoogleMark } from "@/components/GoogleMark";
import { Button, Tooltip } from "@/components/ui";
import { CustomSelect } from "@/components/CustomSelect";
import { countdown, courseLabel, longDate, parseDay, type CalItem } from "./calendarModel";
import { KindMark } from "./CalendarViews";
import { FORM_COPY, TYPES, draftOf, useDeleteItem, useSave, type Draft } from "./ItemForm";
import { useCoverage, type CoveredConcept } from "./useCoverage";

export const CARD_COPY = {
  edit: "Edit",
  delete: "Delete",
  confirmDelete: "Delete?",
  confirmDeleteLabel: "Click again to delete",
  google: "Add to Google Calendar",
  kind: "Kind",
  course: "Course",
  notes: "Notes",
  addTitle: "Add title",
  addNotes: "Add notes",
  pickDate: "Pick a date",
  save: "Save",
  cancel: "Cancel",
  fromGradescope: "From Gradescope",
  fromSyllabus: "From your syllabus",
  addedByYou: "Added by you",
  onGoogle: "On Google Calendar",
  /** `top` names the strongest tier ("mastered", or "proficient" on the skill ladder). */
  covers: (n: number, strongest: number, top = "mastered") => `Covers ${plural(n, "concept")}${strongest ? ` · ${strongest} ${top}` : ""}`,
  more: (n: number) => `+ ${n} more`,
  reading: "Checking what it covers…",
  studyThese: "Study these",
  /** An upcoming exam's way into its milestone in the Tutor. */
  prepare: "Prepare in the Tutor",
  goStudy: "Go study",
} as const;

/** How many concepts the card lists before "+ N more". */
const CONCEPTS_SHOWN = 4;

/** What the item covers: a count, a bar of its concepts' mastery, then the
 *  concepts themselves, weakest first, each with its tier. Nothing when the
 *  course's outline links no concepts to it. */
function Coverage({ concepts, reading }: { concepts: CoveredConcept[] | null; reading: boolean }) {
  if (reading) {
    return <p className={cn(GRID, "m-0 text-sm text-text-muted")}><span aria-hidden />{CARD_COPY.reading}</p>;
  }
  if (!concepts || concepts.length === 0) return null;
  const count = (t: MasteryTier) => concepts.filter((c) => c.tier === t).length;
  const top = (concepts.find((c) => c.tier === "mastered")?.word ?? "mastered").toLowerCase();
  const summary = CARD_COPY.covers(concepts.length, count("mastered"), top);
  const shown = concepts.slice(0, CONCEPTS_SHOWN);
  return (
    <section aria-label={summary} className="flex flex-col gap-1.5" data-testid="calendar-card-coverage">
      <div className={GRID}>
        <span aria-hidden />
        <div className="flex flex-col gap-1.5">
          <p className="m-0 text-sm font-semibold text-text">{summary}</p>
          <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-bg-soft">
            {TIER_ORDER.map((t) => count(t) > 0 && (
              <span key={t} style={{ width: `${(count(t) / concepts.length) * 100}%`, background: TIER_COLOR[t] }} />
            ))}
          </div>
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {shown.map((c) => (
          <li key={c.id} className={cn(GRID, "items-center text-md leading-5")}>
            <span aria-hidden className="size-2 justify-self-center rounded-full" style={{ background: TIER_COLOR[c.tier] }} />
            <span className="flex min-w-0 items-baseline justify-between gap-3">
              <span className="truncate text-text">{c.name}</span>
              <span className="shrink-0 text-sm text-text-dim">{c.word}</span>
            </span>
          </li>
        ))}
        {concepts.length > shown.length && (
          <li className={cn(GRID, "text-sm text-text-dim")}><span aria-hidden />{CARD_COPY.more(concepts.length - shown.length)}</li>
        )}
      </ul>
    </section>
  );
}

/** The leading column and the gap after it: rows below the title indent by both. */
const GRID = "grid grid-cols-[20px_minmax(0,1fr)] gap-x-3";
/** A 32px icon button in the title's line. */
const ACTION = "size-8 p-0 justify-center text-text-dim hover:text-text";
/** An inline control: a field you can see, in the app's field look (ui/field),
 *  sized to the row's text. The negative margin keeps its text on the title's
 *  edge, so the box sits a little outside it. */
const INLINE =
  "-mx-2 w-[calc(100%+1rem)] rounded-sm border border-border bg-bg-input px-2 py-1 text-md leading-5 text-text outline-none " +
  "hover:border-border-strong focus-visible:border-accent focus-visible:shadow-[0_0_0_2px_var(--accent-soft)] " +
  "[transition:border-color_var(--dur-fast)_var(--ease-out),box-shadow_var(--dur-fast)_var(--ease-out)]";
const EASE = [0.22, 1, 0.36, 1] as const;

function Row({ lead, label, children, editing = false }: { lead: React.ReactNode; label: string; children: React.ReactNode; editing?: boolean }) {
  return (
    <div className={cn(GRID, "items-start")}>
      <span aria-hidden className={cn("flex items-center justify-center text-text-dim", editing ? "h-7" : "h-5")}>{lead}</span>
      <div className="min-w-0 text-md leading-5 text-text">
        {!editing && <span className="sr-only">{label}: </span>}
        {children}
      </div>
    </div>
  );
}

/** The app's dropdown (CustomSelect) sized to the row's text, in the same
 *  visible field look as the other inline fields. */
function InlineSelect({ label, value, onChange, options, testid }: {
  label: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; testid: string;
}) {
  return (
    <CustomSelect ariaLabel={label} value={value} onChange={onChange} testId={testid}
      options={options.map((o) => ({ ...o, testId: `${testid}-${o.value}` }))}
      className={cn(
        "-mx-2 w-[calc(100%+1rem)]",
        "[&>button]:border [&>button]:border-border [&>button]:bg-bg-input [&>button]:rounded-sm",
        "[&>button:hover]:border-border-strong [&>button:focus-visible]:border-accent [&>button:focus-visible]:outline-none",
        "[&>button:focus-visible]:shadow-[0_0_0_2px_var(--accent-soft)] [&>button[aria-expanded=true]]:border-accent",
      )}
      triggerStyle={{ padding: "4px 8px", fontSize: 13, lineHeight: "20px" }} />
  );
}

/** The date as words; pressing it opens the browser's date picker. */
function InlineDate({ iso, onChange }: { iso: string; onChange: (iso: string) => void }) {
  const day = iso ? parseDay(iso) : null;
  return (
    <span className={cn(INLINE, "relative block cursor-pointer hover:border-border-strong has-[:focus-visible]:border-accent has-[:focus-visible]:shadow-[0_0_0_2px_var(--accent-soft)]")}>
      <span className={day ? "" : "text-text-muted"}>{day ? `${longDate(day)}, ${day.getFullYear()}` : CARD_COPY.pickDate}</span>
      <input type="date" aria-label={FORM_COPY.date} value={iso} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* not every browser lets a click open it */ } }}
        className="absolute inset-0 size-full cursor-pointer opacity-0" data-testid="calendar-field-date" />
    </span>
  );
}

const kindOfType = (t: string): CalItem["kind"] => (t === "exam" ? "Exam" : t === "quiz" ? "Quiz" : t === "project" ? "Project" : "Homework");

/** Height that eases to whatever its content is (ResizeObserver-measured).
 *  A callback ref: Radix mounts the card's content after this component, so
 *  the observer attaches when the element appears, not on first render. */
function useMeasuredHeight() {
  const [height, setHeight] = React.useState<number | "auto">("auto");
  const observer = React.useRef<ResizeObserver | null>(null);
  const ref = React.useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (!el || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.current.observe(el);
  }, []);
  React.useEffect(() => () => observer.current?.disconnect(), []);
  return { ref, height };
}

/** The card while editing: each row's value made editable in place; Delete
 *  bottom-left (two clicks), Cancel and Save bottom-right. */
function CardEdit({ draft, set, courses, error, saving, onSave, onCancel, deleteArmed, onDelete, delError }: {
  draft: Draft; set: <K extends keyof Draft>(k: K) => (v: Draft[K]) => void; courses: readonly EnrolledCourse[];
  error: string | null; saving: boolean; onSave: () => void; onCancel: () => void;
  deleteArmed: boolean; onDelete: () => void; delError: string | null;
}) {
  return (
    <>
      <div className="flex flex-col gap-1.5" data-testid="calendar-panel-form">
        <Row editing lead={<Icon name="date" size={15} />} label={FORM_COPY.date}>
          <InlineDate iso={draft.iso} onChange={set("iso")} />
        </Row>
        <Row editing lead={<KindMark kind={kindOfType(draft.type)} />} label={FORM_COPY.type}>
          <InlineSelect label={FORM_COPY.type} value={draft.type} onChange={set("type")} testid="calendar-field-type"
            options={TYPES.map(([value, label]) => ({ value, label }))} />
        </Row>
        <Row editing lead={<Icon name="notebook" size={15} />} label={FORM_COPY.course}>
          <InlineSelect label={FORM_COPY.course} value={draft.courseId} onChange={set("courseId")} testid="calendar-field-course"
            options={courses.map((c) => ({ value: c.course_id, label: courseLabel(c) }))} />
        </Row>
        <Row editing lead={<Icon name="menu" size={15} />} label={FORM_COPY.notes}>
          <textarea aria-label={FORM_COPY.notes} placeholder={CARD_COPY.addNotes} rows={2} value={draft.notes} maxLength={2000}
            onChange={(e) => set("notes")(e.target.value)} className={cn(INLINE, "block resize-none placeholder:text-text-muted")}
            data-testid="calendar-field-notes" />
        </Row>
        {error && (
          <p role="alert" className={cn(GRID, "m-0 text-sm text-err")}><span aria-hidden />{error}</p>
        )}
      </div>
      {delError && (
        <p role="alert" className={cn(GRID, "m-0 text-sm text-err")} data-testid="calendar-card-delete-error"><span aria-hidden />{delError}</p>
      )}
      {/* Delete on the left, away from Save; Cancel and Save on the right */}
      <div className="flex items-center gap-1.5">
        <Button variant="ghost" size="sm" className={cn("-ml-2", deleteArmed ? "text-err font-semibold" : "text-text-dim hover:text-err")}
          aria-label={deleteArmed ? CARD_COPY.confirmDeleteLabel : CARD_COPY.delete} onClick={onDelete} data-testid="calendar-card-delete">
          {deleteArmed ? CARD_COPY.confirmDelete : CARD_COPY.delete}
        </Button>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={onCancel} data-testid="calendar-card-cancel">{CARD_COPY.cancel}</Button>
        <Button variant="primary" size="sm" className="px-4" disabled={saving} onClick={onSave} data-testid="calendar-card-save">
          {saving ? FORM_COPY.saving : CARD_COPY.save}
        </Button>
      </div>
    </>
  );
}

/** The card while viewing: the date, the details (kind, course and where the
 *  date came from, notes), what it covers, and the one way on to study. In
 *  the Agenda (`inline`) the row above already shows the date and kind, and
 *  Edit and Google sit at the bottom instead of beside a title. */
function CardView({ item, today, userId, onGoogle, inline, actions, prepareHref, recorded }: {
  item: CalItem; today: Date; userId: string; onGoogle: boolean; inline: boolean; actions: React.ReactNode;
  /** An upcoming exam's milestone; the Agenda's row carries its own. */
  prepareHref: string | null;
  /** What it covers, handed in (a recording): then nothing is read. */
  recorded?: CoveredConcept[];
}) {
  const live = useCoverage(recorded ? "" : userId, item);
  const coverage = recorded ?? live;
  const studyShown = useFlag("hide_study") !== "on";
  const studyLink = studyLinkFor(item, coverage, studyShown);
  const courseName = item.raw.course_name;
  const provenance = provenanceOf(item, onGoogle);
  return (
    <>
      {!inline && (
        /* the date, tucked under the title. It is part of the body that swaps,
           so view and edit trade places in one height change. */
        <p className={cn(GRID, "m-0 -mt-3 text-sm leading-5 text-text-dim")}>
          <span aria-hidden />
          <span>
            {longDate(item.day)}, {item.day.getFullYear()}
            <span aria-hidden className="mx-1.5">·</span>
            {countdown(item.day, today)}
          </span>
        </p>
      )}
      <div className="flex flex-col gap-2">
        {!inline && <Row lead={<KindMark kind={item.kind} />} label={CARD_COPY.kind}>{item.kind}</Row>}
        <Row lead={<Icon name="notebook" size={15} />} label={CARD_COPY.course}>
          {item.course}
          {courseName && courseName !== item.course && <span className="text-text-dim"> · {courseName}</span>}
          {provenance && (
            <span className="block text-sm text-text-dim" data-testid="calendar-card-provenance">{provenance}</span>
          )}
        </Row>
        {item.notes && (
          <Row lead={<Icon name="menu" size={15} />} label={CARD_COPY.notes}>
            <span className="whitespace-pre-wrap text-text-dim">{item.notes}</span>
          </Row>
        )}
      </div>
      <Coverage concepts={coverage} reading={!!item.courseId && coverage === null} />
      {(studyLink || inline || prepareHref) && (
        <div className="flex items-center gap-1">
          {inline && actions}
          {studyLink && (
            <Link href={studyLink.href} className="btn btn--link ml-auto no-underline" data-testid="calendar-card-study">{studyLink.label}</Link>
          )}
          {/* the loop's way to prepare leads: the primary action, on the right */}
          {prepareHref && (
            <Link href={prepareHref} className={cn("btn btn--primary btn--sm no-underline", !studyLink && "ml-auto")} data-testid="calendar-card-prepare">
              {CARD_COPY.prepare}
            </Link>
          )}
        </div>
      )}
    </>
  );
}

/** One simple way on: the concepts it covers, in Flashcards; else the course
 *  in Study. None while reading what it covers, or with Study hidden. */
function studyLinkFor(item: CalItem, coverage: CoveredConcept[] | null, studyShown: boolean) {
  if (!studyShown || !item.courseId) return null;
  if (item.raw.source === "gradescope") {
    return {
      href: studyGuideHref({ course: item.courseId, assignment: item.id, semester: item.raw.semester }),
      label: "Create study guide",
    };
  }
  if (coverage === null) return null;
  return coverage.length > 0
    ? { href: flashcardsHref(item.courseId, coverage.map((c) => c.name)), label: CARD_COPY.studyThese }
    : { href: studyHref(item.courseId), label: CARD_COPY.goStudy };
}

/** Where the date came from, and whether it is on Google: "From your syllabus · On Google Calendar". */
function provenanceOf(item: CalItem, onGoogle: boolean): string {
  const sourceLabels: Record<string, string> = {
    gradescope: CARD_COPY.fromGradescope, syllabus: CARD_COPY.fromSyllabus, manual: CARD_COPY.addedByYou,
  };
  const from = sourceLabels[item.raw.source ?? ""] ?? null;
  return [from, onGoogle ? CARD_COPY.onGoogle : null].filter(Boolean).join(" · ");
}

/** What the shell may ask of an open card: is it editing, and go back. */
export type CardControl = { editing: boolean; stopEdit: () => void };

/** Add to Google Calendar, as Google's G; a tick once the item is there. */
function GoogleButton({ onGoogle, onSend }: { onGoogle: boolean; onSend: () => void }) {
  const label = onGoogle ? CARD_COPY.onGoogle : CARD_COPY.google;
  return (
    <Tooltip content={label}>
      <Button variant="ghost" size="sm" className={cn(ACTION, "relative")} aria-label={label} disabled={onGoogle}
        onClick={onSend} data-testid="calendar-card-google" data-on-google={onGoogle || undefined}>
        <GoogleMark size={15} />
        {onGoogle && (
          <span aria-hidden className="absolute bottom-0.5 right-0.5 grid size-3 place-items-center rounded-full bg-accent text-accent-fg">
            <svg width="7" height="7" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 5.2 4.1 7.3 8 3" /></svg>
          </span>
        )}
      </Button>
    </Tooltip>
  );
}

export function ItemCard({ item, userId, courses, today, googleConnected, onChanged, inline = false, control, prepareHref = null, coverage }: {
  item: CalItem;
  userId: string;
  courses: readonly EnrolledCourse[];
  today: Date;
  googleConnected: boolean;
  /** Something was written: reload the calendar (and close on a delete). */
  onChanged: (closed: boolean) => void;
  /** In an Agenda row rather than a card. */
  inline?: boolean;
  control?: React.Ref<CardControl>;
  /** Where an upcoming exam's Prepare goes. */
  prepareHref?: string | null;
  /** What it covers, handed in (a recording: the landing page's): nothing
   *  is read. Unset in the app. */
  coverage?: CoveredConcept[];
}) {
  const reduced = useReducedMotion();
  const { ref: body, height } = useMeasuredHeight();
  const [resizing, setResizing] = React.useState(false);
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState<Draft>(() => draftOf(item, courses, today));
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  // Each switch removes the control just used: focus moves to the title
  // field, or back to Edit. The swapped body waits for the old one to leave
  // (AnimatePresence "wait"), so the target may mount after the switch: the
  // request stays pending until it does (a callback ref), or is met at once
  // when the target is already there (Edit in the card's header).
  const pending = React.useRef<"title" | "edit" | null>(null);
  const targets = React.useRef<{ title: HTMLInputElement | null; edit: HTMLButtonElement | null }>({ title: null, edit: null });
  const arrived = (k: "title" | "edit", el: HTMLElement | null) => {
    if (el && pending.current === k) { pending.current = null; el.focus(); }
  };
  const titleField = React.useCallback((el: HTMLInputElement | null) => { targets.current.title = el; arrived("title", el); }, []);
  const editButton = React.useCallback((el: HTMLButtonElement | null) => { targets.current.edit = el; arrived("edit", el); }, []);
  React.useEffect(() => {
    const k = pending.current;
    const el = k && targets.current[k];
    if (el && el.isConnected) { pending.current = null; el.focus(); }
  }, [editing]);
  const startEdit = () => { setDraft(draftOf(item, courses, today)); pending.current = "title"; setEditing(true); };
  const { saving, error, save, reset } = useSave(userId, item, () => { onChanged(false); pending.current = "edit"; setEditing(false); });
  const stopEdit = () => { reset(); pending.current = "edit"; setEditing(false); };
  React.useImperativeHandle(control, () => ({ editing, stopEdit }));
  const del = useDeleteItem(userId, item, () => onChanged(true));
  const [sent, setSent] = React.useState(false);
  const onGoogle = !!item.raw.google_event_id || sent;
  const send = () => { exportToGoogleCalendar(userId, [item.id]).then(() => setSent(true)).catch(() => setSent(false)); };

  const google = googleConnected && <GoogleButton onGoogle={onGoogle} onSend={send} />;
  const edit = (
    <Tooltip content={CARD_COPY.edit}>
      <Button ref={editButton} variant="ghost" size="sm" className={ACTION} aria-label={CARD_COPY.edit} onClick={startEdit} data-testid="calendar-card-edit">
        <Icon name="pencil" size={15} />
      </Button>
    </Tooltip>
  );
  const fade = reduced ? { duration: 0 } : { duration: 0.14, ease: EASE };
  return (
    /* clips only while it resizes, so an open dropdown's list can run past it */
    <motion.div initial={false} animate={{ height }} transition={reduced ? { duration: 0 } : { duration: 0.22, ease: EASE }}
      className={cn(resizing ? "overflow-hidden" : "overflow-visible")}
      onAnimationStart={() => setResizing(true)} onAnimationComplete={() => setResizing(false)} data-testid="calendar-card">
      <div ref={body} className={cn("flex flex-col gap-3.5", inline ? "pt-3" : "p-4 pt-3.5")}>
        {/* the title's line: colour · title (a field while editing) · G and Edit.
            In the Agenda the row is the title, until Edit makes it a field. */}
        {(!inline || editing) && (
          <div className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-x-3">
            <span aria-hidden className="mt-1.5 size-3 justify-self-center rounded-xs" style={{ background: item.color }} />
            {editing ? (
              <input ref={titleField} aria-label={FORM_COPY.name} placeholder={CARD_COPY.addTitle} value={draft.title} maxLength={200}
                onChange={(e) => set("title")(e.target.value)} data-testid="calendar-field-title"
                className="w-full min-w-0 border-0 border-b-2 border-border bg-transparent px-0 pb-1 text-lg font-semibold leading-6 text-text outline-none placeholder:text-text-muted focus:border-accent [transition:border-color_var(--dur-fast)_var(--ease-out)]" />
            ) : (
              <h2 className="m-0 text-lg font-semibold leading-6 text-text [overflow-wrap:anywhere]" data-testid="calendar-card-title">{item.title}</h2>
            )}
            <div className="-mt-1 -mr-2 flex items-center">{!editing && <>{google}{edit}</>}</div>
          </div>
        )}
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={editing ? "edit" : "view"} className="flex flex-col gap-3.5"
            initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -2 }} transition={fade}>
            {editing ? (
              <CardEdit draft={draft} set={set} courses={courses} error={error} saving={saving} onSave={() => void save(draft)} onCancel={stopEdit}
                deleteArmed={del.armed} onDelete={del.trigger} delError={del.error} />
            ) : (
              <CardView item={item} today={today} userId={userId} onGoogle={onGoogle} inline={inline}
                actions={<>{edit}{google}</>} prepareHref={inline ? null : prepareHref} recorded={coverage} />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
