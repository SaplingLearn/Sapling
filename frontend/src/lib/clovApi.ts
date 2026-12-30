/** Clov in the Library: one question about whatever is open there (`/api/clov`). */
import { fetchJSON } from "@/lib/api";
import type { WithCrisisSupport } from "@/lib/crisisSupport";
import type { ClovBlock } from "@/lib/notes/clovBlocks";
import type { NoteEdit } from "@/lib/notes/suggestions";
import type { NotesChatTurn } from "@/lib/types";

/** A document the student has open, as Clov is to read it. */
export interface ClovSource {
  document_id: string;
  view: "notes" | "original";
  /** The notes as shown, with edits that are not saved yet; null: as saved. */
  notes: string | null;
  /** They can be changed there, so Clov may suggest changes. */
  editable?: boolean;
}

export interface ClovQuestion {
  message: string;
  /** The one being worked in first. None: Clov is given the Library's list. */
  sources: ClovSource[];
  quote: string | null;
  history: NotesChatTurn[];
  /** The saved chat this goes on with; null starts one. */
  chat_id: string | null;
  /** The answer goes in place of `quote`. */
  rewrite?: boolean;
}

/** Words of a document that an answer rests on. The server has checked that
 *  they are there. */
export interface ClovLink { document_id: string; name: string; quote: string }

/** A change to the notes that Clov suggests. */
export interface ClovEdit extends NoteEdit { document_id: string }

export interface ClovChat { id: string; title: string; updated_at: string }

/** A turn as it is saved. */
export interface ClovTurn {
  role: "user" | "ai";
  text: string;
  quote?: string | null;
  about?: { document_id: string | null; view: "notes" | "original" | "library"; name: string }[];
  links?: ClovLink[];
  blocks?: ClovBlock[];
}

/**
 * What Clov answers. `integrity` is set when the reply is Sapling's own notice
 * about an open learning check: the question quoted one, or the answer gave
 * one away (spec §13 A125).
 */
export type ClovReply =
  {
    reply: string; integrity?: "refused" | "withheld";
    /** Absent on a card or a notice, which are never saved. */
    links?: ClovLink[]; edits?: ClovEdit[]; blocks?: ClovBlock[]; chat_id?: string | null;
  } & WithCrisisSupport;

/** As many documents as one question reads. */
export const MAX_SOURCES = 4;

export const askClov = (userId: string, question: ClovQuestion) =>
  fetchJSON<ClovReply>("/api/clov/ask", {
    method: "POST",
    body: JSON.stringify({ user_id: userId, ...question }),
  });

const mine = (userId: string) => `?user_id=${encodeURIComponent(userId)}`;

/** The latest first. */
export const listClovChats = (userId: string) =>
  fetchJSON<{ chats: ClovChat[] }>(`/api/clov/chats${mine(userId)}`);

export const readClovChat = (chatId: string, userId: string) =>
  fetchJSON<ClovChat & { turns: ClovTurn[] }>(`/api/clov/chats/${chatId}${mine(userId)}`);

export const renameClovChat = (chatId: string, userId: string, title: string) =>
  fetchJSON<ClovChat>(`/api/clov/chats/${chatId}`, {
    method: "PATCH",
    body: JSON.stringify({ user_id: userId, title }),
  });

export const deleteClovChat = (chatId: string, userId: string) =>
  fetchJSON<{ deleted: true }>(`/api/clov/chats/${chatId}${mine(userId)}`, { method: "DELETE" });
