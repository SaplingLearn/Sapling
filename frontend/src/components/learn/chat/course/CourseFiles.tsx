"use client";
// The course page's Course files section (owner, 2026-12-05), under Recent
// concepts in the right column: the course's uploaded materials as a compact
// list, at most five, each with the file glyph, its name (truncated, the whole
// name in its tooltip) and its length ("9 pages") or its category. A file
// opens where the page opens its materials: the artifacts window beside the
// page, as the `material` kind. "All" in the head is the Library; while
// `hide_library` hides it the course page leaves the section out (the files
// are the Library's, lib/artifactKinds.ts).
import React from "react";
import { Icon } from "@/components/Icon";
import { LoadFailed } from "../../tutor/TutorPages";
import { SectionAction } from "../../tutor/SectionAction";
import { categoryLabel, materialCount } from "../artifacts/MapMaterialViews";
import { COURSE_PAGE_COPY } from "./coursePlanCopy";
import { CourseNote, CourseSection } from "./Section";

/** Files the section lists; the rest are in the Library. */
export const FILE_CAP = 5;

export type CourseFile = { id: string; file_name: string; category?: string | null; page_count?: number | null };

/** A file's quiet line: its pages ("9 pages", "14 slides"), else its category; null when neither is known. */
export function fileMeta(f: Pick<CourseFile, "category" | "page_count">): string | null {
  return materialCount({ category: f.category ?? null, pages: f.page_count }) ?? (f.category ? categoryLabel(f.category) : null);
}

function FileRow({ file, onOpen }: { file: CourseFile; onOpen: () => void }) {
  const meta = fileMeta(file);
  return (
    <li className="min-w-0">
      <button type="button" onClick={onOpen} title={file.file_name} data-testid={`chat-course-file-${file.id}`}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-2 py-1.5 text-left font-sans text-md text-text transition-colors duration-[var(--dur-fast)] hover:bg-bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <span aria-hidden="true" className="grid shrink-0 text-text-muted"><Icon name="art-doc" size={16} /></span>
        <span className="min-w-0 flex-1 truncate">{file.file_name}</span>
        {meta && <span className="shrink-0 text-sm text-text-muted">{meta}</span>}
      </button>
    </li>
  );
}

export function CourseFiles({ files, libraryHref, onOpen, onRetry }: {
  /** The course's materials; null while they load. */
  files: readonly CourseFile[] | null;
  /** The Library; null while `hide_library` hides it (no "All"). */
  libraryHref: string | null;
  onOpen: (file: CourseFile) => void;
  /** The materials did not load: Try again. */
  onRetry?: (() => void) | null;
}) {
  const body = () => {
    if (onRetry) return <LoadFailed testId="chat-course-materials-error" what="this course's material" onRetry={onRetry} />;
    if (files === null) return null;
    if (files.length === 0) return <CourseNote>{COURSE_PAGE_COPY.noFiles}</CourseNote>;
    return (
      <ul className="m-0 -mx-2 flex list-none flex-col p-0" data-testid="chat-course-file-list">
        {files.slice(0, FILE_CAP).map((f) => <FileRow key={f.id} file={f} onOpen={() => onOpen(f)} />)}
      </ul>
    );
  };
  return (
    <CourseSection label={COURSE_PAGE_COPY.files} labelId="chat-course-files-label" testId="chat-course-files"
      action={libraryHref && (
        <SectionAction icon={<Icon name="library" />} label={COURSE_PAGE_COPY.allFiles} ariaLabel={COURSE_PAGE_COPY.allFilesLabel}
          href={libraryHref} testId="chat-course-files-all" />
      )}>
      {body()}
    </CourseSection>
  );
}
