"use client";

/**
 * Settings → Profile's "School": the school a student named themselves (at
 * onboarding, or here), for a student whose school Sapling has no course
 * list for. Saved on blur through PATCH /api/profile/{id} `school_name`; an
 * emptied field clears it (sent as null). A student whose school comes from
 * their courses (Boston University) sees that school as the placeholder.
 */
import React from "react";
import { updateProfile } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { useToast } from "@/components/ToastProvider";
import { rememberOwnSchoolName } from "@/lib/useOwnSchoolName";
import { SCHOOL_NAME_MAX, cleanSchoolName } from "@/components/onboarding/customCourses";

export function SchoolField({ userId, initial, fromCourses, className, onSaving }: {
  /** Nothing is drawn without one (Settings before the account is known). */
  userId: string | null | undefined;
  /** The stored school_name; null when there is none. */
  initial: string | null;
  /** The school the profile shows from the student's courses, if any. */
  fromCourses: string | null;
  className?: string;
  /** Counts an in-flight save (Settings' "Saving…" line). */
  onSaving?: (delta: 1 | -1) => void;
}) {
  const toast = useToast();
  const [value, setValue] = React.useState(initial ?? "");
  // The value the server last accepted.
  const saved = React.useRef<string | null>(initial);
  React.useEffect(() => {
    setValue(initial ?? "");
    saved.current = initial;
  }, [initial]);

  const save = async () => {
    if (!userId) return;
    const next = cleanSchoolName(value);
    if (next === saved.current) return;
    onSaving?.(1);
    try {
      await updateProfile(userId, { school_name: next });
      saved.current = next;
      setValue(next ?? "");
      // The course modals follow it (no catalog for a typed school).
      rememberOwnSchoolName(userId, next);
    } catch (err) {
      setValue(saved.current ?? "");
      toast.error(humanizeError(err, "Couldn't save your school. Try again."));
    } finally {
      onSaving?.(-1);
    }
  };

  if (!userId) return null;
  return (
    <div className="settings-field-row">
      <label className="label-micro" htmlFor="settings-school_name">School</label>
      <div>
        <input
          id="settings-school_name"
          data-testid="settings-school-name"
          value={value}
          maxLength={SCHOOL_NAME_MAX}
          autoComplete="organization"
          placeholder={fromCourses || "Your school's name"}
          aria-describedby="settings-school_name-help"
          onChange={e => setValue(e.target.value)}
          onBlur={() => void save()}
          className={className}
        />
        <div id="settings-school_name-help" className="text-xs mt-1 text-text-muted">
          {fromCourses && !value
            ? `From your courses: ${fromCourses}.`
            : "Shown on your profile. Courses you add yourself stay private to you."}
        </div>
      </div>
    </div>
  );
}
