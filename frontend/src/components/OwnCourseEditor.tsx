"use client";

/**
 * The inline editor for one of the student's own (typed) courses, opened by
 * its row's Edit in the Courses & Semesters hub: code, name, credits and a
 * description (what the tutor reads about it),
 * saved through PATCH /api/graph/{uid}/courses/{id}/custom. Only what changed
 * is sent. A code and name another of the student's own courses has already
 * (409 `course_exists`) is said in the form's live line, which keeps the
 * fields as typed.
 */
import React from "react";
import { updateCustomCourse, type CustomCoursePatch, type EnrolledCourse } from "@/lib/api";
import { errorCodeOf, humanizeError, statusOf } from "@/lib/errorMessage";
import { useToast } from "./ToastProvider";
import { CustomCourseForm } from "./CustomCourseForm";

export const COURSE_EXISTS_MESSAGE = "You already have a course with that code and name.";

/** The fields that differ from the course as it is. */
export function customCoursePatch(
  course: Pick<EnrolledCourse, "course_code" | "course_name" | "credits" | "description">,
  code: string, name: string, credits: number | null, description: string | null,
): CustomCoursePatch {
  const patch: CustomCoursePatch = {};
  if (code !== (course.course_code ?? "")) patch.course_code = code;
  if (name !== course.course_name) patch.course_name = name;
  if (credits !== (course.credits ?? null)) patch.credits = credits;
  if (description !== (course.description?.trim() || null)) patch.description = description;
  return patch;
}

/** The course as the server confirmed it after a save. */
export type ConfirmedCourse = Pick<EnrolledCourse, "course_code" | "course_name" | "credits" | "description">;

export function OwnCourseEditor({ userId, course, onDone, onChanged, onSaved, onCrisis }: {
  userId: string;
  course: EnrolledCourse;
  /** Closes the editor (saved or cancelled). */
  onDone: () => void;
  onChanged: () => Promise<void> | void;
  /** The confirmed values, so the row (and the next editor) start from them
   *  even when the course list's refresh fails. */
  onSaved?: (confirmed: ConfirmedCourse) => void;
  /** Shows the crisis-support card when the response carries one (useCrisisSupport's
   *  `intercept`); the edit then saved nothing and the editor stays open as typed. */
  onCrisis?: (response: unknown) => boolean;
}) {
  const toast = useToast();
  const [message, setMessage] = React.useState("");
  // A save that finishes after this editor closed (Cancel, then Edit again)
  // still refreshes the list, but closes nothing: the editor open now is another.
  const live = React.useRef(true);
  React.useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  const save = async (code: string, name: string, credits: number | null, description: string | null): Promise<boolean> => {
    const patch = customCoursePatch(course, code, name, credits, description);
    if (Object.keys(patch).length === 0) {
      onDone();
      return true;
    }
    setMessage("");
    try {
      const saved = await updateCustomCourse(userId, course.course_id, patch);
      // docs/safety/crisis-support.md: the screen fired on what was typed. Nothing
      // was saved; the card is shown, and this is never a successful save.
      if (onCrisis?.(saved) || saved.course_id === null) return false;
      onSaved?.({
        course_code: saved?.course_code ?? code,
        course_name: saved?.course_name ?? name,
        credits: saved?.credits !== undefined ? saved.credits : credits,
        description: "description" in patch ? description : course.description ?? null,
      });
      toast.success(`Saved ${code || name}`);
      await onChanged();
      if (live.current) onDone();
      return true;
    } catch (err) {
      if (!live.current) return false;
      setMessage(statusOf(err) === 409 && errorCodeOf(err) === "course_exists"
        ? COURSE_EXISTS_MESSAGE
        : humanizeError(err, "Couldn't save that course. Try again."));
      return false;
    }
  };
  return (
    <div
      role="group"
      aria-label={`Edit ${course.course_code || course.course_name}`}
      className="px-2.5 pt-2 pb-1"
      data-testid={`manage-courses-editor-${course.course_id}`}
    >
      <CustomCourseForm
        testidPrefix="manage-courses-edit"
        withCredits
        withDescription
        initial={{
          code: course.course_code ?? "", name: course.course_name, credits: course.credits ?? null,
          description: course.description ?? "",
        }}
        clearOnAdd={false}
        lockWhileBusy
        autoFocus
        addLabel="Save"
        busyLabel="Saving…"
        message={message}
        onAdd={save}
        onCancel={onDone}
      />
    </div>
  );
}
