"use client";
// The composer's "+" (owner, 2026-12-06): attach files from the student's
// Library to a message. "+" opens a popover anchored on it (ui/Popover): a
// search field, the course's files as a multi-select list (`listbox`, each
// option with a box, the file glyph, its name, truncated with the whole name
// in its tooltip, and its course), and "Upload a file" at the bottom, which
// goes to the Library's upload. Not a menu: a menu may hold no search field
// (axe `aria-required-children`). Picked files sit as removable chips above
// the field, inside the composer's card, and go with the message (the server
// reads them for that turn: backend/services/tutor_attachments.py); the
// message then shows them as small chips under the student's bubble, after a
// reload too.
//
// With no course (a box outside one) the list holds every file, grouped by
// course. Hidden with the Library (`hide_library`): no "+".
import React, { useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ATTACHED_FILES_MAX } from "@/lib/inputLimits";
import { plural } from "@/lib/plural";
import { Icon } from "../Icon";
import { SearchField } from "../ui/SearchField";
import { CheckBox } from "../ui/Menu";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/Popover";

/** A file a message carries: its document id and its name. */
export type AttachedFile = { id: string; name: string };

/** A Library document the list can show (GET /api/documents/user). */
export type AttachDoc = { id: string; file_name: string; course_id?: string | null };
/** A course, to name a file's (the code first). */
export type AttachCourse = { course_id: string; course_code?: string | null; nickname?: string | null; course_name?: string | null };

/** What "+" picks from. */
export type AttachSource = {
  /** The student's documents; null while they load. */
  documents: readonly AttachDoc[] | null;
  /** The course the composer is in: its files only. Null: every file, by course. */
  courseId: string | null;
  courses?: readonly AttachCourse[] | null;
  /** The Library's upload; null while `hide_library` hides it (then no "+"). */
  uploadHref: string | null;
};

/** The files picked in one composer, until its message is sent. */
export function useAttached() {
  const [picked, setPicked] = useState<AttachedFile[]>([]);
  return {
    picked,
    toggle: (f: AttachedFile) => setPicked((cur) => (cur.some((p) => p.id === f.id)
      ? cur.filter((p) => p.id !== f.id)
      : cur.length < ATTACHED_FILES_MAX ? [...cur, f] : cur)),
    remove: (id: string) => setPicked((cur) => cur.filter((p) => p.id !== id)),
    clear: () => setPicked([]),
  };
}

const courseLabel = (c: AttachCourse | undefined) => (c ? c.course_code || c.nickname || c.course_name || "" : "");

type Group = { key: string; label: string | null; docs: AttachDoc[] };

/** The list's files: the course's, or every file grouped by course; `query` narrows by name. */
export function attachGroups(source: AttachSource, query: string): Group[] {
  const q = query.trim().toLowerCase();
  const docs = (source.documents ?? []).filter((d) => !q || d.file_name.toLowerCase().includes(q));
  if (source.courseId) return [{ key: source.courseId, label: null, docs: docs.filter((d) => d.course_id === source.courseId) }];
  const byCourse = new Map<string, AttachDoc[]>();
  for (const d of docs) byCourse.set(d.course_id ?? "", [...(byCourse.get(d.course_id ?? "") ?? []), d]);
  return [...byCourse].map(([key, list]) => ({
    key, docs: list,
    label: courseLabel(source.courses?.find((c) => c.course_id === key)) || "Other files",
  }));
}

/** One file in the list: a box ticked while it is picked, the file glyph, its
 *  name (truncated, the whole name in its tooltip) and its course. Past the
 *  cap an unpicked file stays listed, disabled. */
function FileOption({ doc, course, checked, full, tabbable, onToggle, onFocus }: {
  doc: AttachDoc; course: string; checked: boolean; full: boolean; tabbable: boolean; onToggle: () => void; onFocus: () => void;
}) {
  const disabled = full && !checked;
  return (
    <div role="option" aria-selected={checked} aria-disabled={disabled || undefined} tabIndex={tabbable ? 0 : -1}
      data-testid={`tutor-attach-file-${doc.id}`} onFocus={onFocus} onClick={() => { if (!disabled) onToggle(); }}
      className={cn(ROW, "aria-disabled:cursor-not-allowed aria-disabled:text-ink-400")}>
      <CheckBox checked={checked} />
      <span aria-hidden className="grid shrink-0 text-text-muted"><Icon name="art-doc" size={15} /></span>
      <span title={doc.file_name} className="min-w-0 flex-1 truncate text-md">{doc.file_name}</span>
      {course && <span className="shrink-0 text-sm font-normal text-text-muted">{course}</span>}
    </div>
  );
}

/** The list's keys (the focus is on an option): Up/Down/Home/End move, Up
 *  from the first goes back to the search field, Space/Enter pick or unpick,
 *  and a letter goes back to the field and searches with it. */
function onListKey(e: React.KeyboardEvent<HTMLElement>, toSearch: () => void, type: (key: string) => void) {
  const options = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'));
  const at = options.indexOf(document.activeElement as HTMLElement);
  const move = (i: number) => { e.preventDefault(); if (i < 0) toSearch(); else options[Math.min(i, options.length - 1)]?.focus(); };
  if (e.key === "ArrowDown") move(at + 1);
  else if (e.key === "ArrowUp") move(at - 1);
  else if (e.key === "Home") move(0);
  else if (e.key === "End") move(options.length - 1);
  else if (e.key === " " || e.key === "Enter") { e.preventDefault(); options[at]?.click(); }
  else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); type(e.key); toSearch(); }
}

const ROW = "flex w-full min-h-10 items-center gap-3 rounded-sm px-3 text-left text-base font-medium text-text no-underline cursor-pointer select-none outline-none hover:bg-bg-subtle focus-visible:bg-bg-subtle";

/** "+" and its popover: the search field, the files (a multi-select list),
 *  and "Upload a file". It opens on the search field; Down goes into the list,
 *  Tab from the list to Upload a file, Escape closes it and puts the focus
 *  back on "+" (Radix Popover). */
export function AttachButton({ source, picked, onToggle, className }: {
  source: AttachSource;
  picked: readonly AttachedFile[];
  onToggle: (f: AttachedFile) => void;
  className: string;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const groups = useMemo(() => attachGroups(source, query).filter((g) => g.docs.length > 0), [source, query]);
  const listed = groups.flatMap((g) => g.docs);
  const full = picked.length >= ATTACHED_FILES_MAX;
  if (!source.uploadHref) return null;
  const courseOf = (d: AttachDoc) => (source.courseId ? "" : courseLabel(source.courses?.find((c) => c.course_id === d.course_id)));
  const empty = source.documents === null ? "Loading your files…" : query.trim() ? "No files match." : source.courseId ? "No files in this course yet." : "No files yet.";
  // the one option Tab stops on: the last one focused while it is listed, else the first
  const tabStop = listed.some((d) => d.id === active) ? active : listed[0]?.id;
  return (
    <Popover onOpenChange={(open) => { if (!open) { setQuery(""); setActive(null); } }}>
      <PopoverTrigger asChild>
        <button type="button" data-testid="tutor-attach" aria-label="Attach material" title="Attach material" className={className}>
          <Icon name="plus" size={15} />
        </button>
      </PopoverTrigger>
      <PopoverContent label="Attach from your library" align="start" side="top" sideOffset={6} width="w-80" className="gap-0.5 p-1.5"
        data-testid="tutor-attach-menu" onOpenAutoFocus={(e) => { e.preventDefault(); searchRef.current?.focus(); }}
        // Esc in the field with a query clears it first (ui/SearchField)
        onEscapeKeyDown={(e) => { if (query && document.activeElement === searchRef.current) e.preventDefault(); }}>
        <SearchField value={query} onChange={setQuery} label="Search your files" placeholder="Search your files" size="sm"
          inputRef={searchRef} testid="tutor-attach-search" className="mb-1 flex-none"
          status={query.trim() ? (listed.length ? plural(listed.length, "file") : empty) : ""}
          inputProps={{ "aria-controls": listed.length ? listId : undefined }}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown") return;
            e.preventDefault();
            document.getElementById(listId)?.querySelector<HTMLElement>('[role="option"]')?.focus();
          }} />
        {listed.length === 0
          ? <p className="m-0 px-3 py-2 text-md text-text-muted" data-testid="tutor-attach-empty">{empty}</p>
          : (
            <div id={listId} role="listbox" aria-multiselectable="true" aria-label="Your files"
              onKeyDown={(e) => onListKey(e, () => searchRef.current?.focus(), (key) => setQuery((q) => q + key))}
              className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
              {groups.map((g) => (
                <div key={g.key} role="group" aria-labelledby={g.label ? `${listId}-${g.key}` : undefined}>
                  {g.label && <div id={`${listId}-${g.key}`} className="label-micro px-3 pt-2 pb-1 text-text-muted">{g.label}</div>}
                  {g.docs.map((d) => (
                    <FileOption key={d.id} doc={d} course={courseOf(d)} full={full} tabbable={d.id === tabStop}
                      checked={picked.some((p) => p.id === d.id)} onFocus={() => setActive(d.id)}
                      onToggle={() => onToggle({ id: d.id, name: d.file_name })} />
                  ))}
                </div>
              ))}
            </div>
          )}
        <div role="separator" className="mx-1.5 my-1 h-px bg-border" />
        <Link href={source.uploadHref} data-testid="tutor-attach-upload" className={cn(ROW, "min-h-11 [&_svg]:text-text-dim")}>
          <Icon name="up" size={15} />Upload a file
        </Link>
      </PopoverContent>
    </Popover>
  );
}

const CHIP = "inline-flex h-7 max-w-56 min-w-0 items-center gap-1.5 rounded-full border border-border bg-bg-subtle pl-2.5 font-sans text-sm text-text";

/** The picked files, above the field inside the composer's card. */
export function AttachedChips({ files, onRemove }: { files: readonly AttachedFile[]; onRemove: (id: string) => void }) {
  if (files.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 px-3 pt-3 pb-0" aria-label="Attached files" data-testid="tutor-attached">
      {files.map((f) => (
        <li key={f.id} data-testid={`tutor-attached-${f.id}`} className={cn(CHIP, "pr-0.5")}>
          <span aria-hidden className="grid shrink-0 text-text-muted"><Icon name="art-doc" size={13} /></span>
          <span title={f.name} className="min-w-0 truncate">{f.name}</span>
          <button type="button" aria-label={`Remove ${f.name}`} title="Remove" onClick={() => onRemove(f.id)}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-text-muted transition-colors duration-(--dur-fast) hover:bg-bg-soft hover:text-text motion-reduce:transition-none">
            <Icon name="x" size={11} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The files a sent message carried, small under the student's bubble (none
 *  while the bubble itself is not painted, ChatMsg.visuallyHidden). */
export function SentFiles({ files, hidden }: { files?: readonly AttachedFile[]; hidden?: boolean }) {
  if (!files?.length || hidden) return null;
  return (
    <ul className="-mt-2.5 m-0 flex max-w-[70%] list-none flex-wrap justify-end gap-1.5 self-end p-0" aria-label="Attached files" data-testid="tutor-sent-files">
      {files.map((f) => (
        <li key={f.id} data-testid={`tutor-sent-file-${f.id}`} className={cn(CHIP, "h-6 pr-2.5 text-xs text-text-dim")}>
          <span aria-hidden className="grid shrink-0 text-text-muted"><Icon name="art-doc" size={12} /></span>
          <span title={f.name} className="min-w-0 truncate">{f.name}</span>
        </li>
      ))}
    </ul>
  );
}
