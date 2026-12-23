"use client";

/**
 * "Add your own course": a code (optional) and a name, and an Add button. A
 * course added this way is the student's own: private to them, never in the
 * catalog, never shared with classmates. Used by onboarding's courses screen
 * and the Courses & Semesters modal; each surface decides what an add does.
 *
 * Enter in either field adds (and is used up there, so onboarding's
 * Enter-for-Next does not also fire). After an add the fields clear and the
 * code field takes focus for the next course. What happened is said in a
 * live region that is on the page from the start.
 */
import React, { useEffect, useId, useRef, useState } from "react";
import { Button, fieldClass } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  CREDITS_INVALID, CREDITS_MAX, CUSTOM_CODE_MAX, CUSTOM_NAME_MAX, DESCRIPTION_HELP, DESCRIPTION_MAX,
  cleanDescription, parseCredits,
} from "@/components/onboarding/customCourses";

export interface CustomCourseFormProps {
  /** Testid stem: `<prefix>-code`, `<prefix>-name`, `<prefix>-credits`,
   *  `<prefix>-description`, `<prefix>-add`, `<prefix>-cancel`, `<prefix>-status`. */
  testidPrefix: string;
  /** Submits the course; resolves true when it went through. `credits` is
   *  null when left empty (always null without `withCredits`). */
  onAdd: (code: string, name: string, credits: number | null, description: string | null) => Promise<boolean> | boolean;
  /** An add is in flight, or no more can be added. */
  disabled?: boolean;
  /** The line under the form: what the last add did, or why none can be added. */
  message?: string;
  /** The fields' and labels' classes, for a surface with its own scale. */
  fieldClassName?: string;
  labelClassName?: string;
  className?: string;
  addLabel?: string;
  busyLabel?: string;
  /** An optional "Credits" field (a whole number, 1 to 12). */
  withCredits?: boolean;
  /** An optional "Description" field (what the tutor reads about the course). */
  withDescription?: boolean;
  /** What the fields start with (an edit). */
  initial?: { code: string; name: string; credits?: number | null; description?: string | null };
  /** Clear the fields after a successful add (an edit form keeps them). */
  clearOnAdd?: boolean;
  /** A Cancel button, for a form that closes. */
  onCancel?: () => void;
  /** The code field takes focus when the form appears (a form opened by a button). */
  autoFocus?: boolean;
  /** The fields are read-only while a submit runs (an editor that closes on
   *  success, where typing during the save would be lost). */
  lockWhileBusy?: boolean;
}

/** The fields' first values, as text: an edit's course, else empty. */
function startValues(initial: CustomCourseFormProps["initial"]) {
  return {
    code: initial?.code ?? "", name: initial?.name ?? "",
    credits: initial?.credits != null ? String(initial.credits) : "",
    description: initial?.description ?? "",
  };
}

const LABEL = "flex min-w-0 flex-col gap-1 text-left text-sm font-medium text-text-dim";

export function CustomCourseForm({
  testidPrefix, onAdd, disabled = false, message = "", fieldClassName, labelClassName, className, addLabel = "Add",
  busyLabel = "Adding…", withCredits = false, withDescription = false, initial, clearOnAdd = true, onCancel, autoFocus = false,
  lockWhileBusy = false,
}: CustomCourseFormProps) {
  const codeId = useId();
  const nameId = useId();
  const creditsId = useId();
  const descriptionId = useId();
  const descriptionHelpId = useId();
  const codeRef = useRef<HTMLInputElement>(null);
  const start = startValues(initial);
  const [code, setCodeState] = useState(start.code);
  const [name, setNameState] = useState(start.name);
  const [credits, setCreditsState] = useState(start.credits);
  const [description, setDescriptionState] = useState(start.description);
  const [error, setError] = useState("");
  // What the fields hold now, for an add that finishes after more typing.
  const typed = useRef(start);
  const setCode = (v: string) => { typed.current.code = v; setCodeState(v); };
  const setName = (v: string) => { typed.current.name = v; setNameState(v); };
  const setCredits = (v: string) => { typed.current.credits = v; setCreditsState(v); setError(""); };
  const setDescription = (v: string) => { typed.current.description = v; setDescriptionState(v); };
  const [busy, setBusy] = useState(false);
  const canAdd = !disabled && !busy && name.trim().length > 0;

  useEffect(() => {
    if (autoFocus) codeRef.current?.focus();
  }, [autoFocus]);

  const add = async () => {
    if (!canAdd) return;
    const parsed = withCredits ? parseCredits(credits) : null;
    if (parsed === "invalid") {
      setError(CREDITS_INVALID);
      return;
    }
    const submitted = { code, name, credits, description };
    setBusy(true);
    try {
      const added = await onAdd(code.trim(), name.trim(), parsed, withDescription ? cleanDescription(description) : null);
      const now = typed.current;
      const unchanged = now.code === submitted.code && now.name === submitted.name
        && now.credits === submitted.credits && now.description === submitted.description;
      // Cleared only if they still hold what was added: newer typing stays.
      if (added && clearOnAdd && unchanged) {
        setCode("");
        setName("");
        setCredits("");
        setDescription("");
        codeRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  // Escape in any field (the description too) closes this form only, never
  // the dialog around it.
  const onEscape = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || !onCancel) return false;
    e.preventDefault();
    e.stopPropagation();
    onCancel();
    return true;
  };
  const readOnly = lockWhileBusy && busy;

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (onEscape(e)) return;
    if (e.key !== "Enter") return;
    e.preventDefault();
    void add();
  };

  return (
    <div className={cn("flex w-full flex-col gap-2", className)}>
      <div className="flex w-full flex-wrap items-end gap-2">
        <label htmlFor={codeId} className={cn(LABEL, "w-32 flex-none", labelClassName)}>
          Code (optional)
          <input
            ref={codeRef}
            id={codeId}
            data-testid={`${testidPrefix}-code`}
            className={cn(fieldClass, fieldClassName)}
            value={code}
            maxLength={CUSTOM_CODE_MAX}
            autoComplete="off"
            placeholder="CHEM 101"
            readOnly={readOnly}
            onChange={e => setCode(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </label>
        <label htmlFor={nameId} className={cn(LABEL, "min-w-40 flex-1", labelClassName)}>
          Course name
          <input
            id={nameId}
            data-testid={`${testidPrefix}-name`}
            className={cn(fieldClass, fieldClassName)}
            value={name}
            maxLength={CUSTOM_NAME_MAX}
            autoComplete="off"
            placeholder="General Chemistry"
            readOnly={readOnly}
            onChange={e => setName(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </label>
        {withCredits && (
          <label htmlFor={creditsId} className={cn(LABEL, "w-24 flex-none", labelClassName)}>
            Credits (optional)
            <input
              id={creditsId}
              data-testid={`${testidPrefix}-credits`}
              className={cn(fieldClass, fieldClassName)}
              value={credits}
              type="number"
              inputMode="numeric"
              min={1}
              max={CREDITS_MAX}
              step={1}
              placeholder="4"
              aria-invalid={error ? true : undefined}
              readOnly={readOnly}
              onChange={e => setCredits(e.target.value)}
              onKeyDown={onKeyDown}
            />
          </label>
        )}
        <Button data-testid={`${testidPrefix}-add`} disabled={!canAdd} onClick={() => void add()}>
          {busy ? busyLabel : addLabel}
        </Button>
        {onCancel && (
          <Button variant="ghost" data-testid={`${testidPrefix}-cancel`} onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {withDescription && (
        <div className="flex w-full flex-col gap-1">
          <label htmlFor={descriptionId} className={cn(LABEL, labelClassName)}>Description (optional)</label>
          <textarea
            id={descriptionId}
            data-testid={`${testidPrefix}-description`}
            className={cn(fieldClass, "resize-y leading-normal", fieldClassName)}
            value={description}
            rows={3}
            maxLength={DESCRIPTION_MAX}
            aria-describedby={descriptionHelpId}
            placeholder="What the course covers, how it's taught"
            readOnly={readOnly}
            onChange={e => setDescription(e.target.value)}
            onKeyDown={onEscape}
          />
          <p id={descriptionHelpId} className="m-0 text-xs text-text-muted">{DESCRIPTION_HELP}</p>
        </div>
      )}
      <p className="m-0 text-sm text-text-muted" aria-live="polite" data-testid={`${testidPrefix}-status`}>
        {error || message}
      </p>
    </div>
  );
}
