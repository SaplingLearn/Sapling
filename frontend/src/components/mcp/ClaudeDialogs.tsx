"use client";
import React from "react";
import Dialog from "@/components/Dialog";
import { Button } from "@/components/ui";

export type PickerCourse = { id: string; code: string; name: string };

/**
 * Which courses Claude may read and write: every course (including ones the
 * student adds later, `course_ids: null`) or only the ones picked here.
 */
export function CoursePickerDialog({
  open,
  courses,
  value,
  saving = false,
  onSave,
  onClose,
}: {
  open: boolean;
  courses: PickerCourse[];
  /** The connection's `course_ids`: null = all courses. */
  value: string[] | null;
  saving?: boolean;
  onSave: (next: string[] | null) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = React.useState<"all" | "some">(value === null ? "all" : "some");
  const [picked, setPicked] = React.useState<Set<string>>(new Set(value ?? []));
  const nothingPicked = mode === "some" && picked.size === 0;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Dialog open={open} onClose={onClose} labelledBy="mcp-courses-title" size="md">
      <form
        data-testid="mcp-courses-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (nothingPicked) return;
          onSave(mode === "all" ? null : courses.filter((c) => picked.has(c.id)).map((c) => c.id));
        }}
      >
        <h2 id="mcp-courses-title" className="h-serif m-0 pr-9 text-2xl">
          Choose courses
        </h2>
        <p className="mt-1.5 mb-4 text-md text-text-dim">Claude can only see and add to the courses you choose.</p>
        <fieldset className="m-0 p-0 border-0 flex flex-col gap-2">
          <legend className="sr-only">Courses Claude can use</legend>
          <label className="flex items-center gap-2.5 text-base text-text cursor-pointer">
            <input
              type="radio"
              name="mcp-courses-mode"
              checked={mode === "all"}
              onChange={() => setMode("all")}
              data-testid="mcp-courses-all"
            />
            All courses, including ones you add later
          </label>
          <label className="flex items-center gap-2.5 text-base text-text cursor-pointer">
            <input
              type="radio"
              name="mcp-courses-mode"
              checked={mode === "some"}
              onChange={() => setMode("some")}
              data-testid="mcp-courses-some"
            />
            Only the courses I pick
          </label>
        </fieldset>
        {mode === "some" && (
          <fieldset className="mt-3 mb-0 mx-0 py-2 px-3 border border-border rounded-sm flex flex-col gap-1.5">
            <legend className="sr-only">Pick courses</legend>
            {courses.length === 0 ? (
              <p className="m-0 text-md text-text-muted">You have no courses yet.</p>
            ) : (
              courses.map((c) => (
                <label key={c.id} className="flex items-center gap-2.5 py-1 text-md text-text cursor-pointer">
                  <input
                    type="checkbox"
                    checked={picked.has(c.id)}
                    onChange={() => toggle(c.id)}
                    data-testid={`mcp-courses-pick-${c.id}`}
                  />
                  <span className="font-semibold">{c.code}</span>
                  <span className="text-text-dim">{c.name}</span>
                </label>
              ))
            )}
          </fieldset>
        )}
        {nothingPicked && courses.length > 0 && (
          <p className="mt-2 mb-0 text-sm text-text-muted">Pick at least one course.</p>
        )}
        <div className="mt-5 flex justify-end gap-2.5">
          <Button onClick={onClose} data-testid="mcp-courses-cancel">
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={saving || nothingPicked} data-testid="mcp-courses-save">
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Disconnect asks first: Claude loses access at once, what it saved stays. */
export function DisconnectDialog({
  open,
  busy = false,
  error = null,
  onConfirm,
  onClose,
}: {
  open: boolean;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} labelledBy="mcp-disconnect-title" size="sm">
      <div data-testid="mcp-disconnect-dialog">
        <h2 id="mcp-disconnect-title" className="h-serif m-0 pr-9 text-2xl">
          Disconnect Claude?
        </h2>
        <p className="mt-2 mb-0 text-md text-text-dim">
          Claude loses access to your Sapling account right away. What it saved stays in Sapling, and you
          can connect again anytime.
        </p>
        {error && (
          <p role="alert" data-testid="mcp-disconnect-error" className="mt-3 mb-0 text-md text-err">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2.5">
          <Button onClick={onClose} data-testid="mcp-disconnect-cancel">
            Cancel
          </Button>
          <Button variant="danger" onClick={onConfirm} disabled={busy} data-testid="mcp-disconnect-confirm">
            {busy ? "Disconnecting…" : "Disconnect"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
