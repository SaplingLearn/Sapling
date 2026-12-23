// Sapling's HTTP client. One module per backend domain under `lib/api/`,
// mirroring `backend/services/<domain>/`; this file is the barrel every caller
// has always imported as `@/lib/api`, so it re-exports every public name and no
// import site had to change when the old 2,700-line module was split.
//
// Shared plumbing lives in `api/client.ts` (base URL, the one sanctioned fetch
// wrapper, the global-401 listeners) and `api/stream.ts` (the tutor/loop SSE
// chat consumer). A domain module calls those instead of reimplementing them.
//
// A feature-scoped client that was already its own file stays where it is:
// `lib/quiz/api.ts`, `lib/studyGuide/api.ts`, `lib/flashcardSetsApi.ts`,
// `lib/topicChecklistApi.ts`.

// The error every failed response is thrown as lives in lib/apiError.ts, shared
// with the SSE client; re-exported here, where callers have always imported it.
export { ApiError, type ApiErrorFields } from '@/lib/apiError';

// Plumbing, re-exported by name: `readFileAsBase64` (api/client.ts) and
// `ChatResult` (api/stream.ts) are package-internal and were never part of this
// surface. The rest of the stream machinery is: the three event packs
// (lib/chatArtifactEvents.ts, lib/tutorActivity.ts, lib/chatStartEvents.ts) type
// their handlers against `StreamEventHandler`, and lib/chatStart.ts drives
// `consumeChatStream` itself.
export { API_URL, fetchJSON, onSessionExpired } from './api/client';
export {
  ChatStreamError, consumeChatStream, shouldFallBackToJson, type GraphDelta, type StreamChatHandlers,
  type StreamEvent, type StreamEventHandler,
} from './api/stream';

export * from './api/academics';
export * from './api/admin';
export * from './api/aiPlans';
export * from './api/adminAnalytics';
export * from './api/auth';
export * from './api/calendar';
export * from './api/careers';
export * from './api/documents';
export * from './api/feedback';
export * from './api/flags';
export * from './api/flashcards';
export * from './api/gamification';
export * from './api/gradebook';
export * from './api/gradescope';
export * from './api/journal';
export * from './api/loop';
export * from './api/notes';
export * from './api/passkeys';
export * from './api/onboarding';
export * from './api/profile';
export * from './api/promoCard';
export * from './api/social';
export * from './api/tutor';
