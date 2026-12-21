"use client";
/**
 * The upload rights notice (issue #1087 step 9), behind the client-visible
 * `document_originals` flag.
 *
 * With the flag on, Sapling keeps the file a student uploads (encrypted, for
 * them alone) and uses course material to help classmates in the same course.
 * Every upload surface shows a short notice saying so, and before a student's
 * first upload it asks them to confirm they have the right to upload the file.
 * The confirmation is remembered on this device per account, so it is asked
 * once, not on every upload.
 *
 * The key is per account already (`<prefix><user id>`), so it is deliberately
 * not in `lib/userScopedStorage.ts`: signing out and back in must not ask
 * again, the way onboarding's age gate is kept. Storage may be unavailable
 * (private mode, a blocked iframe): a read then counts as "not confirmed" and
 * a write is dropped, so the worst case is being asked again.
 */
import React from "react";

import { useFlag } from "@/context/FlagsContext";

export const DOCUMENT_ORIGINALS_FLAG = "document_originals";

export const UPLOAD_RIGHTS_KEY_PREFIX = "sapling.upload-rights.v1:";

export const UPLOAD_RIGHTS_NOTICE =
  "Only upload files you have the right to use for your own study. Your files stay private to you; Sapling uses course material to help classmates in the same course.";

export const UPLOAD_RIGHTS_CONFIRM = "I have the right to upload these files for my own study.";

function keyFor(userId: string): string {
  return `${UPLOAD_RIGHTS_KEY_PREFIX}${userId}`;
}

/** Whether this account already confirmed on this device. Never throws. */
export function readUploadRights(userId: string): boolean {
  if (!userId || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(keyFor(userId)) !== null;
  } catch {
    return false;
  }
}

/** Remember this account's confirmation. Never throws. */
export function writeUploadRights(userId: string): void {
  if (!userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(keyFor(userId), new Date().toISOString());
  } catch {
    // Storage unavailable: the student is asked again next time.
  }
}

export interface UploadRights {
  /** The flag is on: show the notice. */
  show: boolean;
  /** Ask for the confirmation (flag on, not confirmed on this device yet). */
  ask: boolean;
  /** The checkbox's state while asking. */
  checked: boolean;
  setChecked: (checked: boolean) => void;
  /** An upload may start: nothing to ask, or the box is ticked. */
  ready: boolean;
  /** Call when an upload starts: stores the confirmation if one was given. */
  remember: () => void;
}

/**
 * The notice's state for one upload surface. `open` re-reads storage when a
 * long-lived dialog opens again, so a confirmation given in it last time is
 * not asked for twice; within one opening the checkbox stays put after the
 * upload starts (no control vanishes from under the student).
 */
export function useUploadRights(userId: string, open = true): UploadRights {
  const show = useFlag(DOCUMENT_ORIGINALS_FLAG) === "on";
  const [stored, setStored] = React.useState(() => readUploadRights(userId));
  const [checked, setChecked] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setStored(readUploadRights(userId));
    setChecked(false);
  }, [userId, open]);

  const ask = show && !stored;
  const ready = !ask || checked;
  const remember = React.useCallback(() => {
    if (ask && checked) writeUploadRights(userId);
  }, [ask, checked, userId]);

  return { show, ask, checked, setChecked, ready, remember };
}
