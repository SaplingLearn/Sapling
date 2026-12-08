import { fetchJSON } from './client';
import type { WithCrisisSupport } from '@/lib/crisisSupport';
import type { LinkedConcept, Note } from '@/lib/types';

// Notes, their linked concepts and the AI actions on them:
// backend/routes/notes.py over services/notes_service.py.

export const listNotes = (userId: string, courseId?: string) => {
  const qs = courseId ? `?course_id=${encodeURIComponent(courseId)}` : '';
  // `no-cache`: the route answers `max-age=30`, and a re-read right after a
  // write (lib/readCache.ts refreshes on every visit) must not be served the
  // browser's copy from before it. The ETag still makes an unchanged list a
  // cheap 304.
  return fetchJSON<{ notes: Note[] }>(`/api/notes/user/${userId}${qs}`, { cache: 'no-cache' });
};

export const createNote = (
  userId: string,
  courseId: string,
  title = '',
  body = '',
  tags: string[] = [],
) =>
  fetchJSON<Note>('/api/notes', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, course_id: courseId, title, body, tags }),
  });

export const getNote = (noteId: string, userId: string) =>
  fetchJSON<Note>(`/api/notes/${noteId}?user_id=${encodeURIComponent(userId)}`);

export const patchNote = (
  noteId: string,
  userId: string,
  patch: Partial<Pick<Note, 'title' | 'body' | 'tags' | 'course_id'>>,
  // `keepalive` lets a final autosave survive a page unload (tab close /
  // navigation) instead of being cancelled mid-flight.
  opts?: { keepalive?: boolean },
) =>
  fetchJSON<Note>(`/api/notes/${noteId}`, {
    method: 'PATCH',
    body: JSON.stringify({ user_id: userId, ...patch }),
    keepalive: opts?.keepalive,
  });

export const deleteNote = (noteId: string, userId: string) =>
  fetchJSON<{ deleted: boolean }>(
    `/api/notes/${noteId}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

export const listNoteConcepts = (noteId: string, userId: string) =>
  fetchJSON<{ concepts: LinkedConcept[] }>(
    `/api/notes/${noteId}/concepts?user_id=${encodeURIComponent(userId)}`,
  );

export const linkNoteConcept = (noteId: string, userId: string, conceptNodeId: string) =>
  fetchJSON<{ linked: boolean }>(`/api/notes/${noteId}/concepts`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, concept_node_id: conceptNodeId }),
  });

export const unlinkNoteConcept = (noteId: string, userId: string, conceptNodeId: string) =>
  fetchJSON<{ unlinked: boolean }>(
    `/api/notes/${noteId}/concepts/${encodeURIComponent(conceptNodeId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

export const summarizeNote = (noteId: string, userId: string) =>
  // docs/safety/crisis-support.md: a crisis answer carries `crisis_support` and no summary.
  fetchJSON<{ summary?: string } & WithCrisisSupport>(`/api/notes/${noteId}/summarize`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId }),
  });

export const extractNoteConcepts = (noteId: string, userId: string) =>
  // `withheld` (spec §13 A125): names held back for giving away an open check's answer;
  // a crisis-support response carries the card instead (no concepts, nothing linked),
  // or beside the result on a crisis line in the note (`crisis_support_alongside`)
  fetchJSON<{ concepts?: string[]; linked?: number; withheld?: number } & WithCrisisSupport>(
    `/api/notes/${noteId}/extract-concepts`,
    { method: 'POST', body: JSON.stringify({ user_id: userId }) },
  );

export const noteChat = (noteId: string, userId: string, message: string) =>
  fetchJSON<{ reply: string } & WithCrisisSupport>(`/api/notes/${noteId}/chat`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, message }),
  });

export const sendNoteToTutor = (noteId: string, userId: string) =>
  fetchJSON<{ topic?: string; course_id?: string; preface?: string } & WithCrisisSupport>(
    `/api/notes/${noteId}/send-to-tutor`,
    { method: 'POST', body: JSON.stringify({ user_id: userId }) },
  );

export const generateQuizFromNote = (noteId: string, userId: string) =>
  fetchJSON<{ concept_node_id: string; concept_name: string }>(
    `/api/notes/${noteId}/generate-quiz`,
    { method: 'POST', body: JSON.stringify({ user_id: userId }) },
  );
