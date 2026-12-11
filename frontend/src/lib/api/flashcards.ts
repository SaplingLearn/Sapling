import { fetchJSON } from './client';
import type { WithCrisisSupport } from '@/lib/crisisSupport';

// Flashcards and the import/generate pipeline: backend/routes/flashcards.py
// over services/flashcards/ and services/flashcard_import_service.py.

export interface GenerateFlashcardsResponse {
  flashcards: any[];
  context_used?: { documents_found: number; weak_concepts_found: number };
  /** Cards held back for giving away an open learning check's answer (spec §13 A125). */
  withheld?: number;
}

// `semester` (term label, #141) grounds generation in that term's course
// documents; omitted = every term. `courseId` (#829) scopes the documents to
// the selected course by id — without it the backend matches `topic` against
// the student's enrolled courses. JSON.stringify drops either when unset.
export const generateFlashcards = (
  userId: string,
  topic: string,
  count = 5,
  semester?: string,
  courseId?: string,
) =>
  // docs/safety/crisis-support.md: a crisis answer carries `crisis_support` and no cards.
  fetchJSON<GenerateFlashcardsResponse & WithCrisisSupport>('/api/flashcards/generate', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, topic, count, semester, course_id: courseId }),
  });

// `semester` scopes the list to that term's offerings (term-less cards stay
// visible); ""/undefined = All semesters, the unscoped default (#141).
export const getFlashcards = (userId: string, topic?: string, semester?: string) => {
  const params = new URLSearchParams();
  if (topic) params.set('topic', topic);
  if (semester) params.set('semester', semester);
  const qs = params.toString();
  return fetchJSON<{ flashcards: any[] }>(
    `/api/flashcards/user/${userId}${qs ? `?${qs}` : ''}`
  );
};

export const rateFlashcard = (userId: string, cardId: string, rating: number) =>
  fetchJSON<{ ok: boolean }>('/api/flashcards/rate', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, card_id: cardId, rating }),
  });

export const deleteFlashcard = (userId: string, cardId: string) =>
  fetchJSON<{ ok: boolean }>(
    `/api/flashcards/${encodeURIComponent(cardId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

// Flashcard import
export interface ImportCard { front: string; back: string }
// `withheld` (spec §13 A125): cards held back for giving away an open learning
// check's answer; on cleanup, the whole cleanup was held back.
export interface ImportParseResponse { cards: ImportCard[]; errors: { row: number; message: string }[]; withheld?: number }
export interface ImportCommitResponse { inserted: number; skipped_duplicates: number }
export interface ImportGenerateResponse { cards: ImportCard[]; withheld?: number }

export const importParse = (
  userId: string,
  source: "anki" | "xlsx" | "url" | "ocr",
  payload: string,
  options: Record<string, unknown> = {},
) =>
  fetchJSON<ImportParseResponse>(`/api/flashcards/import/parse`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, source, payload, options }),
  });

export const importCommit = (
  userId: string,
  courseId: string | null,
  topic: string,
  cards: ImportCard[],
  dedup = true,
) =>
  fetchJSON<ImportCommitResponse>(`/api/flashcards/import/commit`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, course_id: courseId, topic, cards, dedup }),
  });

export const importGenerate = (
  userId: string,
  args:
    | { source: "paste"; text: string; count: number; difficulty: "recall" | "application" | "conceptual" }
    | { source: "library_doc"; documentId: string; count: number; difficulty: "recall" | "application" | "conceptual" },
) =>
  fetchJSON<ImportGenerateResponse & WithCrisisSupport>(`/api/flashcards/import/generate`, {
    method: "POST",
    body: JSON.stringify({
      user_id: userId,
      source: args.source,
      text: args.source === "paste" ? args.text : undefined,
      document_id: args.source === "library_doc" ? args.documentId : undefined,
      count: args.count,
      difficulty: args.difficulty,
    }),
  });

export const importCleanup = (userId: string, cards: ImportCard[]) =>
  fetchJSON<{ cards: ImportCard[]; withheld?: number }>(`/api/flashcards/import/cleanup`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, cards }),
  });

export const importCloze = (userId: string, paragraph: string) =>
  fetchJSON<{ cards: ImportCard[]; withheld?: number } & WithCrisisSupport>(`/api/flashcards/import/cloze`, {
    method: "POST",
    body: JSON.stringify({ user_id: userId, paragraph }),
  });
