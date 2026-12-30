/** Clov in the Library: one question about whatever is open there (`/api/clov`). */
import { fetchJSON } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";
import type { NotesChatTurn } from "@/lib/types";

/** A document the student has open, as Clov is to read it. */
export interface ClovSource {
  document_id: string;
  view: "notes" | "original";
  /** The notes as shown, with edits that are not saved yet; null: as saved. */
  notes: string | null;
}

export interface ClovQuestion {
  message: string;
  /** The one being worked in first. None: Clov is given the Library's list. */
  sources: ClovSource[];
  quote: string | null;
  history: NotesChatTurn[];
}

/**
 * What Clov answers. `integrity` is set when the reply is Sapling's own notice
 * about an open learning check: the question quoted one, or the answer gave
 * one away (spec §13 A125).
 */
export type ClovReply =
  { reply: string; integrity?: "refused" | "withheld" } & WithCrisisSupport;

/** As many documents as one question reads. */
export const MAX_SOURCES = 4;

export const askClov = (userId: string, question: ClovQuestion) =>
  fetchJSON<ClovReply>("/api/clov/ask", {
    method: "POST",
    body: JSON.stringify({ user_id: userId, ...question }),
  });
