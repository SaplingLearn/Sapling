"use client";
/**
 * The upload rights notice (issue #1087 step 9): what Sapling does with an
 * uploaded file, and, before a student's first upload, the confirmation that
 * they may upload it. Shared by the Library's "Where Does This Belong?"
 * dialog and the upload modal; the state is `lib/upload/uploadRights.ts`.
 *
 * Renders nothing while the `document_originals` flag is off.
 */
import React from "react";

import { cn } from "@/lib/cn";
import { UPLOAD_RIGHTS_CONFIRM, UPLOAD_RIGHTS_NOTICE, type UploadRights } from "@/lib/upload/uploadRights";

export interface UploadRightsNoticeProps {
  rights: UploadRights;
  /** The surface's prefix: the root is `{testid}`, the checkbox `{testid}-confirm`. */
  testid: string;
  className?: string;
}

export function UploadRightsNotice({ rights, testid, className }: UploadRightsNoticeProps) {
  const noticeId = React.useId();
  if (!rights.show) return null;
  return (
    <div
      data-testid={testid}
      className={cn("flex flex-col gap-2 rounded-md border border-border bg-bg-subtle px-3.5 py-3", className)}
    >
      <p id={noticeId} className="m-0 text-md leading-normal text-text-dim">
        {UPLOAD_RIGHTS_NOTICE}
      </p>
      {rights.ask && (
        <label className="flex cursor-pointer items-start gap-2.5 text-md font-semibold text-text">
          <input
            type="checkbox"
            data-testid={`${testid}-confirm`}
            className="mt-0.5 size-4 shrink-0 cursor-pointer accent-accent"
            checked={rights.checked}
            aria-describedby={noticeId}
            aria-required="true"
            onChange={e => rights.setChecked(e.target.checked)}
          />
          <span>{UPLOAD_RIGHTS_CONFIRM}</span>
        </label>
      )}
    </div>
  );
}
