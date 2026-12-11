"use client";
// The calendar's item form: the draft, validation and the save, shared by the
// two places an item is edited (its card, ItemPopover, with its own inline
// fields; and the side panel, ItemPanel, for a new date or an undated item),
// and the side panel's boxed fields.
import React from "react";
import { deleteAssignment, saveAssignments, updateAssignment, type EnrolledCourse } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { useConfirm } from "@/lib/useConfirm";
import { fieldClass } from "@/components/ui";
import { CustomSelect } from "@/components/CustomSelect";
import { cn } from "@/lib/cn";
import { courseLabel, isoOf, type CalItem } from "./calendarModel";

export const FORM_COPY = {
  name: "Name",
  date: "Date",
  type: "Type",
  course: "Course",
  notes: "Notes",
  save: "Save changes",
  saving: "Saving…",
  cancel: "Cancel",
  needName: "Give it a name.",
  needDate: "Pick a date.",
  saveFailed: "Couldn't save that. Try again.",
  deleteFailed: "Couldn't delete that. Try again.",
} as const;

export const TYPES = [["exam", "Exam"], ["quiz", "Quiz"], ["homework", "Homework"], ["project", "Project"], ["reading", "Reading"], ["other", "Other"]] as const;

export type Draft = { title: string; iso: string; type: string; courseId: string; notes: string };

export function draftOf(item: CalItem | null, courses: readonly EnrolledCourse[], today: Date): Draft {
  if (item) return { title: item.title, iso: item.iso, type: item.raw.assignment_type || item.kind.toLowerCase(), courseId: item.courseId ?? "", notes: item.notes };
  return { title: "", iso: isoOf(today), type: "exam", courseId: courses[0]?.course_id ?? "", notes: "" };
}

/** The app's field (ui/field). */
const Z = { gap: "gap-4", label: "flex flex-col gap-1.5 text-base font-semibold", input: cn(fieldClass, "min-h-10 font-normal text-base"), error: "text-base" } as const;

export function ItemForm({ draft, setDraft, courses, error, firstRef }: {
  draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>>; courses: readonly EnrolledCourse[]; error: string | null;
  firstRef: React.RefObject<HTMLInputElement | null>;
}) {
  const z = Z;
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setDraft((d) => ({ ...d, [k]: e.target.value }));
  return (
    <div className={cn("flex flex-col", z.gap)} data-testid="calendar-panel-form">
      <label className={z.label}>{FORM_COPY.name}
        <input ref={firstRef} className={z.input} value={draft.title} maxLength={200} onChange={set("title")} data-testid="calendar-field-title" />
      </label>
      <div className={cn("flex flex-col", z.gap)}>
        <label className={z.label}>{FORM_COPY.date}
          <input type="date" className={z.input} value={draft.iso} onChange={set("iso")} data-testid="calendar-field-date" />
        </label>
        <div className={z.label}>{FORM_COPY.type}
          <CustomSelect ariaLabel={FORM_COPY.type} value={draft.type} onChange={(v) => setDraft((d) => ({ ...d, type: v }))}
            testId="calendar-field-type" className="w-full" triggerStyle={{ minHeight: 40, fontSize: 14 }}
            options={TYPES.map(([value, label]) => ({ value, label, testId: `calendar-field-type-${value}` }))} />
        </div>
      </div>
      <div className={z.label}>{FORM_COPY.course}
        <CustomSelect ariaLabel={FORM_COPY.course} value={draft.courseId} onChange={(v) => setDraft((d) => ({ ...d, courseId: v }))}
          testId="calendar-field-course" className="w-full" triggerStyle={{ minHeight: 40, fontSize: 14 }}
          options={courses.map((c) => ({ value: c.course_id, label: courseLabel(c), testId: `calendar-field-course-${c.course_id}` }))} />
      </div>
      <label className={z.label}>{FORM_COPY.notes}
        <textarea className={z.input} rows={3} value={draft.notes} maxLength={2000} onChange={set("notes")} data-testid="calendar-field-notes" />
      </label>
      {error && <p role="alert" className={cn("m-0 text-err", z.error)}>{error}</p>}
    </div>
  );
}

/** Validates the draft and writes it: an update for an item, a new one for null. */
export function useSave(userId: string, item: CalItem | null, onSaved: () => void) {
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const save = async (d: Draft) => {
    if (!d.title.trim()) return setError(FORM_COPY.needName);
    if (!d.iso) return setError(FORM_COPY.needDate);
    setSaving(true);
    setError(null);
    const fields = { title: d.title.trim(), due_date: d.iso, assignment_type: d.type, course_id: d.courseId || undefined, notes: d.notes };
    try {
      if (item) await updateAssignment(item.id, userId, fields);
      else await saveAssignments(userId, [{ ...fields, notes: d.notes || null }]);
      onSaved();
    } catch (err) {
      setError(humanizeError(err, FORM_COPY.saveFailed));
    } finally {
      setSaving(false);
    }
  };
  /** Forget a shown error (the form is being left). */
  const reset = () => setError(null);
  return { saving, error, save, reset };
}

/** Delete, on a second click (useConfirm): the item's card and the side panel
 *  both offer it. A failure is kept to show beside the control. */
export function useDeleteItem(userId: string, item: CalItem | null, onDeleted: () => void) {
  const [error, setError] = React.useState<string | null>(null);
  const confirm = useConfirm(async () => {
    if (!item) return;
    setError(null);
    try {
      await deleteAssignment(item.id, userId);
      onDeleted();
    } catch (err) {
      setError(humanizeError(err, FORM_COPY.deleteFailed));
    }
  });
  return { ...confirm, error };
}
