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
import React, { useId, useRef, useState } from "react";
import { Button, fieldClass } from "@/components/ui";
import { cn } from "@/lib/cn";
import { CUSTOM_CODE_MAX, CUSTOM_NAME_MAX } from "@/components/onboarding/customCourses";

export interface CustomCourseFormProps {
  /** Testid stem: `<prefix>-code`, `<prefix>-name`, `<prefix>-add`, `<prefix>-status`. */
  testidPrefix: string;
  /** Adds the course; resolves true when it was added (the fields then clear). */
  onAdd: (code: string, name: string) => Promise<boolean> | boolean;
  /** An add is in flight, or no more can be added. */
  disabled?: boolean;
  /** The line under the form: what the last add did, or why none can be added. */
  message?: string;
  /** The fields' and labels' classes, for a surface with its own scale. */
  fieldClassName?: string;
  labelClassName?: string;
  className?: string;
  addLabel?: string;
}

const LABEL = "flex min-w-0 flex-col gap-1 text-left text-sm font-medium text-text-dim";

export function CustomCourseForm({
  testidPrefix, onAdd, disabled = false, message = "", fieldClassName, labelClassName, className, addLabel = "Add",
}: CustomCourseFormProps) {
  const codeId = useId();
  const nameId = useId();
  const codeRef = useRef<HTMLInputElement>(null);
  const [code, setCodeState] = useState("");
  const [name, setNameState] = useState("");
  // What the fields hold now, for an add that finishes after more typing.
  const typed = useRef({ code: "", name: "" });
  const setCode = (v: string) => { typed.current.code = v; setCodeState(v); };
  const setName = (v: string) => { typed.current.name = v; setNameState(v); };
  const [busy, setBusy] = useState(false);
  const canAdd = !disabled && !busy && name.trim().length > 0;

  const add = async () => {
    if (!canAdd) return;
    const submitted = { code, name };
    setBusy(true);
    try {
      const added = await onAdd(code.trim(), name.trim());
      // Cleared only if they still hold what was added: newer typing stays.
      if (added && typed.current.code === submitted.code && typed.current.name === submitted.name) {
        setCode("");
        setName("");
        codeRef.current?.focus();
      }
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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
            onChange={e => setName(e.target.value)}
            onKeyDown={onKeyDown}
          />
        </label>
        <Button data-testid={`${testidPrefix}-add`} disabled={!canAdd} onClick={() => void add()}>
          {busy ? "Adding…" : addLabel}
        </Button>
      </div>
      <p className="m-0 text-sm text-text-muted" aria-live="polite" data-testid={`${testidPrefix}-status`}>
        {message}
      </p>
    </div>
  );
}
