"use client";
import React from "react";
import { Button, Chip, Toggle } from "@/components/ui";
import { useFlag } from "@/context/FlagsContext";
import { useToast } from "@/components/ToastProvider";
import { humanizeError } from "@/lib/errorMessage";
import { keepNote } from "@/lib/mcpApi";
import { plural } from "@/lib/plural";
import { MCP_FLAG } from "./ClaudeSection";
import { ClaudeMark } from "./ClaudeMark";
import { ClaudeNotice } from "./ClaudeConnectedCard";

// Notes Claude saved (Trov #169): the "All notes / From Claude" filter, the
// "Claude added N notes" banner with Keep all, the From Claude chip on a row,
// and the Keep / Remove bar on a note that waits for review. Everything here
// is hidden while flag `mcp_connect` is off.

export type NoteSourceFilter = "all" | "claude";

/** The note fields these pieces read (the notetaker's Note has them). */
export type ReviewableNote = {
  id: string;
  source?: "app" | "mcp";
  reviewState?: "pending" | "kept" | null;
};

export const fromClaude = (n: ReviewableNote) => n.source === "mcp";
export const awaitingReview = (n: ReviewableNote) => n.source === "mcp" && n.reviewState === "pending";

/**
 * The review state of the notetaker's notes. `setReviewState` writes the
 * page's own copy of the notes, so a Keep shows at once; a failed Keep puts
 * the note back to pending and says so.
 */
export function useClaudeNoteReview<N extends ReviewableNote>({
  userId,
  notes,
  setReviewState,
}: {
  userId: string;
  notes: N[];
  setReviewState: (ids: string[], state: "pending" | "kept") => void;
}) {
  const on = useFlag(MCP_FLAG) === "on";
  const toast = useToast();
  const [filter, setFilter] = React.useState<NoteSourceFilter>("all");
  const [keeping, setKeeping] = React.useState(false);

  const pending = on ? notes.filter(awaitingReview) : [];

  const keep = async (ids: string[]) => {
    if (!userId || ids.length === 0) return;
    setKeeping(true);
    setReviewState(ids, "kept");
    const results = await Promise.allSettled(ids.map((id) => keepNote(id, userId)));
    const failed = ids.filter((_, i) => results[i].status === "rejected");
    if (failed.length) {
      setReviewState(failed, "pending");
      const first = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
      toast.error(`Couldn't keep ${plural(failed.length, "note")}: ${humanizeError(first?.reason, "Try again.")}`);
    }
    setKeeping(false);
    return failed.length === 0;
  };

  return {
    on,
    filter: on ? filter : "all",
    setFilter,
    /** The notes the list shows under the filter. */
    visible: <T extends ReviewableNote>(list: T[]) => (on && filter === "claude" ? list.filter(fromClaude) : list),
    pendingCount: pending.length,
    keeping,
    keep: (id: string) => keep([id]),
    keepAll: () => keep(pending.map((n) => n.id)),
  };
}

/** The list's "All notes / From Claude" filter. */
export function NotesSourceToggle({
  value,
  onChange,
}: {
  value: NoteSourceFilter;
  onChange: (next: NoteSourceFilter) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span id="mcp-notes-filter-label" className="sr-only">
        Show
      </span>
      <Toggle
        size="sm"
        value={value}
        onChange={onChange}
        labelledBy="mcp-notes-filter-label"
        testid="mcp-notes-filter"
        options={[
          { value: "all", label: "All notes" },
          { value: "claude", label: "From Claude" },
        ]}
      />
    </div>
  );
}

/** Over the list while any note Claude saved waits for review. */
export function ClaudeNotesBanner({
  count,
  busy = false,
  onKeepAll,
}: {
  count: number;
  busy?: boolean;
  onKeepAll: () => void;
}) {
  return (
    <ClaudeNotice
      testid="mcp-notes-banner"
      actions={
        <Button size="sm" onClick={onKeepAll} disabled={busy} data-testid="mcp-notes-keep-all">
          Keep all
        </Button>
      }
    >
      <span className="text-sm">
        <span className="font-semibold">Claude added {plural(count, "note")}.</span> Keep what helps, remove the
        rest.
      </span>
    </ClaudeNotice>
  );
}

/** On a row whose note waits for review, and beside "Kept" once it is kept. */
export function FromClaudeChip({ testid }: { testid?: string }) {
  return (
    <Chip variant="accent" className="text-xs shrink-0" data-testid={testid}>
      From Claude
    </Chip>
  );
}

/**
 * Above a note Claude saved that waits for review: Keep marks it kept, Remove
 * is the notetaker's own delete (the existing trash).
 */
export function ClaudeNoteReviewBar({
  savedWhen,
  busy = false,
  onKeep,
  onRemove,
}: {
  /** When it was saved, already worded ("2m ago"). */
  savedWhen: string;
  busy?: boolean;
  onKeep: () => void;
  onRemove: () => void;
}) {
  return (
    <div
      data-testid="mcp-note-review"
      className="flex items-center gap-3 flex-wrap py-3.5 px-4 rounded-md bg-bg-panel border border-border shadow-sm"
    >
      <ClaudeMark size="sm" />
      <div className="flex-1 min-w-50 text-md font-semibold text-text">Saved by Claude · {savedWhen}</div>
      <Button variant="ghost" size="sm" className="text-err" onClick={onRemove} disabled={busy} data-testid="mcp-note-remove">
        Remove
      </Button>
      <Button variant="primary" size="sm" onClick={onKeep} disabled={busy} data-testid="mcp-note-keep">
        Keep
      </Button>
    </div>
  );
}

/** In place of the bar once the note is kept. Focusable, so Keep can hand focus to it. */
export const ClaudeNoteKeptLine = React.forwardRef<HTMLParagraphElement, { when: string }>(function ClaudeNoteKeptLine(
  { when },
  ref,
) {
  return (
    <p
      ref={ref}
      tabIndex={-1}
      data-testid="mcp-note-kept"
      className="m-0 flex items-center gap-2 text-sm text-text-muted outline-none"
    >
      <FromClaudeChip />
      Kept {when}
    </p>
  );
});

/** Focus the open note's row in the list, once the list has re-rendered:
 *  where focus goes when the control that had it (Remove, Keep all) is gone. */
export function focusActiveNoteRow(): void {
  window.setTimeout(() => {
    if (typeof document === "undefined") return;
    document.querySelector<HTMLElement>('[data-testid^="notes-row-"][aria-current="true"]')?.focus();
  }, 0);
}

/**
 * The bar or the kept line for the open note, or nothing for a note the app
 * wrote. Keep removes the bar its button sits in, so focus moves to the kept
 * line; Remove deletes the note, so focus moves to the note now open in the list.
 */
export function ClaudeNoteStatus({
  note,
  when,
  busy,
  onKeep,
  onRemove,
}: {
  note: ReviewableNote;
  when: string;
  busy: boolean;
  onKeep: () => Promise<boolean | undefined>;
  onRemove: () => Promise<void>;
}) {
  const keptRef = React.useRef<HTMLParagraphElement>(null);
  const [focusKept, setFocusKept] = React.useState(false);
  React.useEffect(() => {
    if (focusKept && keptRef.current) {
      keptRef.current.focus();
      setFocusKept(false);
    }
  }, [focusKept, note.reviewState]);

  if (!fromClaude(note)) return null;
  if (note.reviewState === "kept") return <ClaudeNoteKeptLine ref={keptRef} when={when} />;
  if (note.reviewState !== "pending") return null;
  return (
    <ClaudeNoteReviewBar
      savedWhen={when}
      busy={busy}
      onKeep={() => {
        setFocusKept(true);
        void onKeep();
      }}
      onRemove={() => {
        // After the delete settles the list has opened the next note: focus its row.
        void onRemove().then(focusActiveNoteRow);
      }}
    />
  );
}
