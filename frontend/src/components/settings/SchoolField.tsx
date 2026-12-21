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

export function SchoolField({ userId, editable = true, initial, fromCourses, className, onSaving, onSaved }: {
  /** Nothing is drawn without one (Settings before the account is known). */
  userId: string | null | undefined;
  /** Only a student who typed their own school gets the field (a Boston
   *  University student typing "Boston University" would lose the catalog). */
  editable?: boolean;
  /** The stored school_name; null when there is none. */
  initial: string | null;
  /** The school the profile shows from the student's courses, if any. */
  fromCourses: string | null;
  className?: string;
  /** Counts an in-flight save (Settings' "Saving…" line). */
  onSaving?: (delta: 1 | -1) => void;
  /** A save the server accepted, so the parent's copy is the saved one. */
  onSaved?: (value: string | null) => void;
}) {
  const toast = useToast();
  const [value, setValueState] = React.useState(initial ?? "");
  // What the field holds now, for a save that finishes after more typing.
  const valueRef = React.useRef(initial ?? "");
  const setValue = React.useCallback((v: string) => {
    valueRef.current = v;
    setValueState(v);
  }, []);
  // The value the server last accepted.
  const saved = React.useRef<string | null>(initial);
  // Saves run one after another, so an older one can never finish last.
  const queue = React.useRef<Promise<void>>(Promise.resolve());
  React.useEffect(() => {
    // A new stored value from the parent (not the echo of our own save): an
    // untouched field shows it; a draft being typed stays (an earlier field's
    // save confirming late must not wipe it).
    if (initial === saved.current) return;
    const untouched = valueRef.current === (saved.current ?? "");
    saved.current = initial;
    if (untouched) setValue(initial ?? "");
  }, [initial, setValue]);

  /** Sets the field only if it still holds what was submitted (a newer draft wins). */
  const settle = (submitted: string, shown: string) => {
    if (valueRef.current === submitted) setValue(shown);
  };

  const send = async (id: string, submitted: string) => {
    const next = cleanSchoolName(submitted);
    if (next === saved.current) {
      settle(submitted, next ?? "");
      return;
    }
    onSaving?.(1);
    try {
      await updateProfile(id, { school_name: next });
      saved.current = next;
      settle(submitted, next ?? "");
      // The course modals follow it (no catalog for a typed school).
      rememberOwnSchoolName(id, next);
      onSaved?.(next);
    } catch (err) {
      settle(submitted, saved.current ?? "");
      toast.error(humanizeError(err, "Couldn't save your school. Try again."));
    } finally {
      onSaving?.(-1);
    }
  };

  const save = () => {
    if (!userId) return;
    const submitted = value;
    queue.current = queue.current.then(() => send(userId, submitted));
  };

  if (!userId || !editable) return null;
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
          onBlur={save}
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
