// The stream events of an artifact a chat turn makes
// (docs/design/tutor-artifacts-in-chat.md), as consumeChatStream's handler
// entries (lib/api.ts STREAM_EVENT_HANDLERS spreads them in). Kept here so
// lib/api.ts stays under its size ceiling (max-lines-baseline.json).
//
// - `progress`: a tool call's step goes to `onProgress`, as before; step
//   `artifact` (sent while the asked-for artifact is made, before any token)
//   goes to `onArtifactMaking` with `{kind, label}`.
// - `artifact`: the artifact (made, failed, or "which one?") to `onArtifact`;
//   `done.artifact` repeats it.
import type { StreamEventHandler } from '@/lib/api';
import type { LoopArtifactMaking, LoopTurnArtifact } from '@/lib/loopStatusTypes';

export const CHAT_ARTIFACT_EVENT_HANDLERS: [string, StreamEventHandler][] = [
  ['progress', (ev, _p, h) => {
    if (ev.step === 'artifact') h.onArtifactMaking?.(ev.data as unknown as LoopArtifactMaking);
    else h.onProgress?.(ev.step);
  }],
  ['artifact', (ev, _p, h) => h.onArtifact?.(ev.data as unknown as LoopTurnArtifact)],
];
