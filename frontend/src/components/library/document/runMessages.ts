/** Why a reading or an added file did not go through, in words for the student. */
import { aiLimitOf, type UploadOutcome } from "@/lib/api";
import type { ApiError } from "@/lib/apiError";
import { humanizeError, statusOf } from "@/lib/errorMessage";
import { aiLimitReachedMessage } from "@/lib/resetTime";
import { UPLOAD_ALLOWED, UPLOAD_MAX_BYTES } from "@/lib/uploadLimits";

const UNCHANGED = "Your summary and concepts are as they were.";

export const TIMED_OUT =
  "Reading took longer than 4 minutes, so Sapling stopped waiting. Reload in a few minutes to see if it finished.";

function limitMessage(err: unknown): string | null {
  const limit = aiLimitOf(err);
  return limit && `${aiLimitReachedMessage(limit.resetAt)} ${UNCHANGED}`;
}

/** "in 25 minutes", from a Retry-After in seconds. */
function waitFor(seconds: number | undefined): string {
  if (!seconds) return "later";
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? "in a minute" : `in ${minutes} minutes`;
}

/** A run the server turned away, or a connection that dropped. */
export function refusedRunMessage(err: unknown): string {
  const limit = limitMessage(err);
  if (limit) return limit;
  switch (statusOf(err)) {
    case 404:
      return "This document is no longer in your Library, so there is nothing to read.";
    case 409:
      return humanizeError(err, "Sapling cannot read this file again right now. It may already be reading it. Wait a minute, then reload.");
    case 429:
      return `You have read files again as often as one hour allows. Try again ${waitFor((err as ApiError).retryAfterSec)}.`;
    case undefined:
      return "The connection dropped before Sapling finished. Reload in a minute to see if the reading was saved.";
    default:
      return `Sapling could not read the file just now. ${UNCHANGED} Try again in a minute.`;
  }
}

/** A run that started and did not finish. The server's own sentence says why. */
export function failedRunMessage(outcome: Extract<UploadOutcome, { kind: "failed" }>): string {
  return limitMessage(outcome) ?? outcome.message;
}

/** Why a picked file cannot be added, before it is sent. */
export function unusableFile(file: File): string | null {
  if (!UPLOAD_ALLOWED.test(file.name)) return "Choose a PDF, Word, PowerPoint or Excel file.";
  if (file.size > UPLOAD_MAX_BYTES) return `That file is larger than ${UPLOAD_MAX_BYTES / (1024 * 1024)} MB. Choose a smaller one.`;
  return null;
}

/** Why the server did not take the file. */
export function attachFailedMessage(err: unknown): string {
  switch (statusOf(err)) {
    case 404:
      return "This document is no longer in your Library.";
    case 409:
      return humanizeError(err, "This document cannot take a file. It may already have one. Reload to see.");
    case 451:
      return humanizeError(err, "This file was removed for a copyright or policy reason, so it cannot be added again.");
    case 503:
      return "Sapling could not save the file just now. Try again in a minute.";
    default:
      return humanizeError(err, "The file could not be added. Try again.");
  }
}
