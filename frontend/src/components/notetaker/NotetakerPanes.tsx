"use client";
/**
 * The notetaker's panes (app/(shell)/notetaker/page.tsx): the notes list, the
 * editor and the detail rail, with the note's shape they draw. Presentational:
 * the page owns the notes, the autosave and the agent actions and hands each
 * pane its state and handlers, so the landing page can draw the same panes on
 * a sample note (landing-v5 features/art/notes).
 */
import React from "react";
import { Icon } from "@/components/Icon";
import { SearchField } from "@/components/ui/SearchField";
import { ReturnBackLink } from "@/components/ReturnBackLink";
import type { AutosaveStatus } from "@/lib/notes/useNoteAutosave";
import { NOTE_BODY_MAX, NOTE_TITLE_MAX } from "@/lib/inputLimits";
import { now } from "@/lib/testMode";
import { sentenceCase } from "@/lib/sentenceCase";
import { cn } from "@/lib/cn";

export type Mastery = "mastered" | "learning" | "struggling" | "unexplored";

export type Course = {
  id: string;
  name: string;
  code: string;
  color: string;
};

// `courseId`: the concept's own course (#866 K05: Send to tutor's goal names only its note's course's)
export type Concept = { id: string; name: string; course: string; courseId: string | null; mastery: Mastery };

export type Note = {
  id: string;
  title: string;
  body: string;
  courseId: string;
  updatedAt: Date;
  tags: string[];
  linkedConcepts: Concept[];
  lastSummary: string | null;
  /** Who wrote it (flag `mcp_connect`): absent reads as the app. */
  source?: "app" | "mcp";
  /** A note Claude saved asks for review until it is kept. */
  reviewState?: "pending" | "kept" | null;
};

export const MASTERY_COLOR: Record<Mastery, string> = {
  mastered: "var(--state-mastery)",
  learning: "var(--state-progress)",
  struggling: "var(--state-struggle)",
  unexplored: "var(--state-neutral)",
};

export function relTime(d: Date) {
  const diff = now() - d.getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString();
}

export function NotesList({
  notes,
  totalCount,
  courses,
  activeId,
  courseFor,
  query,
  onQueryChange,
  courseFilter,
  onCourseFilterChange,
  onSelect,
  onCreate,
  header,
  banner,
  rowChip,
}: {
  notes: Note[];
  totalCount: number;
  courses: Course[];
  activeId: string;
  courseFor: (id: string) => Course;
  query: string;
  onQueryChange: (v: string) => void;
  courseFilter: string | null;
  onCourseFilterChange: (v: string | null) => void;
  onSelect: (id: string) => void;
  onCreate: () => void;
  /** Under the list's label: a filter of the page's own (From Claude). */
  header?: React.ReactNode;
  /** Above the rows: a notice about them (Claude added N notes). */
  banner?: React.ReactNode;
  /** After a row's title: a short label (From Claude). */
  rowChip?: (note: Note) => React.ReactNode;
}) {
  return (
    <aside
      className="card p-0 flex flex-col min-h-0 overflow-hidden"
    >
      <div className="pt-3.5 px-4 pb-2.5 border-b border-b-border">
        <div
          className="flex items-center justify-between mb-2.5"
        >
          <div className="label-micro">All notes</div>
          <span className="mono text-xs text-text-muted">
            {notes.length}
            {courseFilter ? ` / ${totalCount}` : ""}
          </span>
        </div>
        {header && <div className="mb-2.5">{header}</div>}
        <SearchField
          value={query}
          onChange={onQueryChange}
          label="Search notes"
          placeholder="Search notes…"
          size="sm"
          testid="notes-search"
          className="mb-2.5"
        />
        {courses.length > 0 && (
          <div className="flex flex-wrap gap-1">
            <CourseFilterChip
              active={courseFilter === null}
              label="All"
              onClick={() => onCourseFilterChange(null)}
            />
            {courses.map((c) => (
              <CourseFilterChip
                key={c.id}
                active={courseFilter === c.id}
                label={c.code}
                color={c.color}
                onClick={() =>
                  onCourseFilterChange(courseFilter === c.id ? null : c.id)
                }
              />
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-1.5">
        {banner && <div className="mb-1.5">{banner}</div>}
        {notes.length === 0 ? (
          <div
            className="py-5 px-3 text-sm text-text-muted text-center"
          >
            No notes match the current filters.
          </div>
        ) : (
          notes.map((n) => {
            const isActive = n.id === activeId;
            const c = courseFor(n.courseId);
            return (
              <button
                key={n.id}
                type="button"
                data-testid={`notes-row-${n.id}`}
                aria-current={isActive || undefined}
                onClick={() => onSelect(n.id)}
                className={cn("block w-full text-left py-2.5 px-3 mb-0.5 rounded-sm border-0 cursor-pointer [transition:background_var(--dur-fast)_var(--ease)]", isActive ? "bg-bg-soft" : "bg-transparent", isActive ? "text-text" : "text-text-dim", isActive ? "font-semibold" : "font-normal")}
              >
                <div className="flex items-center gap-2 mb-1">
                  <span className="flex-1 min-w-0 text-md overflow-hidden text-ellipsis whitespace-nowrap">
                    {n.title || "Untitled note"}
                  </span>
                  {rowChip?.(n)}
                </div>
                <div
                  className="flex items-center gap-1.5 text-xs text-text-muted font-normal"
                >
                  <span
                    className="w-[7px] h-[7px] rounded-[50%] shrink-0" style={{ background: c.color }}
                  />
                  <span>{c.code}</span>
                  <span aria-hidden>·</span>
                  <span>{relTime(n.updatedAt)}</span>
                </div>
              </button>
            );
          })
        )}
      </div>

      <div className="p-2.5 border-t border-t-border">
        <button
          type="button"
          onClick={onCreate}
          className="btn btn--primary w-full justify-center inline-flex"
        >
          <Icon name="plus" size={13} /> New note
        </button>
      </div>
    </aside>
  );
}

function CourseFilterChip({
  active,
  label,
  color,
  onClick,
}: {
  active: boolean;
  label: string;
  color?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("chip", "cursor-pointer border border-transparent inline-flex items-center gap-[5px]", active ? "bg-accent-soft" : "bg-bg-soft", active ? "text-accent" : "text-text-dim", active ? "border-accent-border" : "border-transparent")}
    >
      {color && (
        <span
          className="w-[7px] h-[7px] rounded-[50%] inline-block" style={{ background: color }}
        />
      )}
      {label}
    </button>
  );
}

export function NoteEditor({
  note,
  onChange,
  saveStatus,
  onRetrySave,
  fullscreen,
  onToggleFullscreen,
  banner,
}: {
  note: Note;
  onChange: (patch: Partial<Note>) => void;
  saveStatus: AutosaveStatus;
  onRetrySave: () => void;
  fullscreen: boolean;
  onToggleFullscreen: () => void;
  /** Under the title: a bar about this note (Claude saved it: Keep or Remove). */
  banner?: React.ReactNode;
}) {

  return (
    <section
      className={cn("p-0 flex flex-col min-h-0 overflow-hidden w-full border border-current [transition:background_var(--dur-slow)_var(--ease),_border-color_var(--dur-slow)_var(--ease),_box-shadow_var(--dur-slow)_var(--ease),_border-radius_var(--dur-slow)_var(--ease)]", fullscreen ? "bg-transparent" : "bg-bg-panel", fullscreen ? "border-transparent" : "border-border", fullscreen ? "rounded-none" : "rounded-lg", fullscreen ? "shadow-none" : "shadow-sm")}
    >
      <div
        className={cn("border-b border-b-current flex items-start gap-3 [transition:padding_var(--dur-slow)_var(--ease),_border-color_var(--dur-slow)_var(--ease)]", fullscreen ? "pt-12 px-14 pb-5" : "pt-5 px-7 pb-4", fullscreen ? "border-transparent" : "border-border")}
      >
        <input
          value={note.title}
          maxLength={NOTE_TITLE_MAX}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder="Untitled note"
          className={cn("h-serif", "flex-1 min-w-0 font-medium tracking-[-0.015em] leading-[1.2] text-text bg-transparent border-0 p-0 [transition:font-size_var(--dur-slow)_var(--ease)]", fullscreen ? "text-[42px]" : "text-4xl")}
        />
        <button
          type="button"
          className="btn btn--ghost btn--sm shrink-0"
          onClick={onToggleFullscreen}
          title={fullscreen ? "Exit fullscreen (Esc)" : "Fullscreen editor"}
        >
          <Icon name={fullscreen ? "x" : "max"} size={12} />
        </button>
      </div>

      {banner && <div className={fullscreen ? "pt-4 px-14" : "pt-4 px-7"}>{banner}</div>}

      <div
        className={cn("flex-1 min-h-0 overflow-y-auto [transition:padding_var(--dur-slow)_var(--ease)]", fullscreen ? "py-6 px-14" : "py-5 px-7")}
      >
        <textarea
          value={note.body}
          maxLength={NOTE_BODY_MAX}
          onChange={(e) => onChange({ body: e.target.value })}
          placeholder="Start writing — Sapling will pick up concepts as you go."
          className={cn("body-serif", "w-full border-0 resize-none [background:transparent] leading-[1.7] text-text font-serif [transition:font-size_var(--dur-slow)_var(--ease)]", fullscreen ? "min-h-[calc(100vh_-_280px)]" : "min-h-80", fullscreen ? "text-base" : "text-[15px]")}
        />
      </div>

      <div
        className={cn("border-t border-t-current flex items-center justify-between gap-3 text-xs text-text-muted font-sans tracking-[0.04em] [transition:padding_var(--dur-slow)_var(--ease),_background_var(--dur-slow)_var(--ease),_border-color_var(--dur-slow)_var(--ease)]", fullscreen ? "py-3.5 px-14" : "py-2.5 px-5.5", fullscreen ? "border-transparent" : "border-border", fullscreen ? "bg-transparent" : "bg-bg-inset")}
      >
        {saveStatus === "error" ? (
          <span
            role="status"
            className="inline-flex items-center gap-1.5 text-state-struggle"
          >
            <Icon name="x" size={11} />
            Couldn&apos;t save ·
            <button
              type="button"
              className="btn btn--ghost btn--sm py-0 px-1.5 text-xs text-inherit"
              onClick={onRetrySave}
            >
              Retry
            </button>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            <Icon name={saveStatus === "saved" ? "check" : "pencil"} size={11} />
            {saveStatus === "saving"
              ? "Saving…"
              : saveStatus === "unsaved"
                ? "Unsaved changes"
                : `Saved · ${relTime(note.updatedAt)}`}
          </span>
        )}
        <span className="inline-flex items-center gap-3">
          <span>{note.body.split(/\s+/).filter(Boolean).length} words</span>
          <span>{note.body.length} chars</span>
          {fullscreen && <span>Esc to exit</span>}
        </span>
      </div>
    </section>
  );
}

export function NoteDetail({
  note,
  course,
  busy,
  onSummarize,
  onExtract,
  onGenerateQuiz,
  onSendToTutor,
  onOpenConceptPicker,
  onUnlinkConcept,
  onAddTag,
  onRemoveTag,
  onDelete,
}: {
  note: Note;
  course: Course;
  busy: string | null;
  onSummarize: () => void;
  onExtract: () => void;
  /** null while Quiz is hidden (`hide_quiz`), and Send to tutor while the Tutor is (`hide_tutor`). */
  onGenerateQuiz: (() => void) | null;
  onSendToTutor: (() => void) | null;
  onOpenConceptPicker: () => void;
  onUnlinkConcept: (id: string) => void;
  onAddTag: (tag: string) => void;
  onRemoveTag: (tag: string) => void;
  onDelete: () => void;
}) {
  const [adding, setAdding] = React.useState(false);
  const [draftTag, setDraftTag] = React.useState("");
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (adding) inputRef.current?.focus();
  }, [adding]);

  const commitTag = () => {
    if (draftTag.trim()) onAddTag(draftTag);
    setDraftTag("");
    setAdding(false);
  };

  return (
    <aside
      className="flex flex-col gap-4 min-h-0 overflow-y-auto"
    >
      {/* opened from the Tutor (`?return=`): the way back there, top right */}
      <div className="flex justify-end empty:hidden"><ReturnBackLink /></div>
      <div className="card p-(--pad-lg)">
        <div className="label-micro mb-2.5">
          Linked concepts
        </div>
        {note.linkedConcepts.length === 0 ? (
          <div className="text-sm text-text-muted">
            No concepts linked yet. Sapling will surface them as you write.
          </div>
        ) : (
          <div className="flex flex-col gap-1">
            {note.linkedConcepts.map((c) => (
              <div
                key={c.id}
                data-testid="note-concept"
                className="flex items-center gap-2.5 py-2 px-2.5 rounded-sm bg-bg-subtle w-full"
              >
                <span
                  className="w-2 h-2 rounded-[50%] shrink-0" style={{ background: MASTERY_COLOR[c.mastery] }}
                />
                <span className="flex-1 text-md text-text">
                  {c.name}
                </span>
                <span
                  className="mono text-sm text-text-muted"
                >
                  {sentenceCase(c.mastery)}
                </span>
                <button
                  type="button"
                  onClick={() => onUnlinkConcept(c.id)}
                  title="Unlink concept"
                  aria-label={`Unlink ${c.name}`}
                  className="bg-transparent border-0 cursor-pointer text-text-muted p-0.5 inline-flex"
                >
                  <Icon name="x" size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
        <button
          type="button"
          className="btn btn--ghost btn--sm mt-2.5 w-full justify-center inline-flex"
          onClick={onOpenConceptPicker}
        >
          <Icon name="plus" size={11} /> Link concept
        </button>
      </div>

      <div className="card p-(--pad-lg)">
        <div className="label-micro mb-2.5">
          Tags
        </div>
        <div className="flex flex-wrap gap-1.5">
          {note.tags.length === 0 && !adding && (
            <span className="text-sm text-text-muted">No tags.</span>
          )}
          {note.tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onRemoveTag(t)}
              title={`Remove ${t}`}
              className="chip cursor-pointer inline-flex items-center gap-[5px] border border-transparent"
            >
              {t}
              <Icon name="x" size={9} />
            </button>
          ))}
          {adding ? (
            <input
              ref={inputRef}
              value={draftTag}
              onChange={(e) => setDraftTag(e.target.value)}
              onBlur={commitTag}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitTag();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setDraftTag("");
                  setAdding(false);
                }
              }}
              placeholder="tag"
              className="chip bg-bg-input border border-dashed border-border-strong text-text w-20"
            />
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="chip bg-transparent border border-dashed border-border-strong cursor-pointer"
            >
              + Add
            </button>
          )}
        </div>
      </div>

      <div className="card p-(--pad-lg)">
        <div className="label-micro mb-2.5">
          Sapling actions
        </div>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            className="btn btn--ghost justify-start text-left"
            onClick={onSummarize}
            disabled={busy !== null}
            data-testid="note-summarize"
          >
            <Icon name="sparkle" size={13} />{" "}
            {busy === "summarize" ? "Summarizing…" : "Summarize note"}
          </button>
          <button
            type="button"
            className="btn btn--ghost justify-start text-left"
            onClick={onExtract}
            disabled={busy !== null}
            data-testid="note-extract"
          >
            <Icon name="brain" size={13} />{" "}
            {busy === "extract" ? "Extracting…" : "Extract concepts"}
          </button>
          {onGenerateQuiz && <button type="button" className="btn btn--ghost justify-start text-left" onClick={onGenerateQuiz}
            disabled={busy !== null || note.linkedConcepts.length === 0} data-testid="note-generate-quiz">
            <Icon name="flask" size={13} />{" "}
            {busy === "quiz" ? "Building quiz…" : "Generate quiz"}
          </button>}
          {onSendToTutor && <button type="button" className="btn btn--ghost justify-start text-left" onClick={onSendToTutor}
            disabled={busy !== null} data-testid="note-send-to-tutor">
            <Icon name="bolt" size={13} />{" "}
            {busy === "tutor" ? "Opening tutor…" : "Send to tutor"}
          </button>}
        </div>
        {note.lastSummary && (
          <div
            className="mt-3 p-2.5 rounded-sm bg-bg-subtle text-sm leading-[1.6] text-text-dim"
            data-testid="note-summary"
          >
            <div
              className="label-micro mb-1 text-2xs"
            >
              Last summary
            </div>
            {note.lastSummary}
          </div>
        )}
      </div>

      <div className="card p-(--pad-lg)">
        <div className="label-micro mb-2.5">
          Note info
        </div>
        <dl
          className="m-0 grid grid-cols-[auto_1fr] gap-y-1.5 gap-x-3 text-sm"
        >
          <dt className="text-text-muted">Course</dt>
          <dd className="m-0 text-text">{course.name}</dd>
          <dt className="text-text-muted">Updated</dt>
          <dd className="m-0 text-text">{relTime(note.updatedAt)}</dd>
          <dt className="text-text-muted">Concepts</dt>
          <dd className="mono m-0 text-text">
            {note.linkedConcepts.length}
          </dd>
        </dl>
        <button
          type="button"
          onClick={onDelete}
          disabled={busy !== null}
          className="btn btn--danger btn--sm mt-3 w-full justify-center inline-flex"
        >
          <Icon name="x" size={11} />{" "}
          {busy === "delete" ? "Deleting…" : "Delete note"}
        </button>
      </div>
    </aside>
  );
}
