'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { getLocalSeedSources, getLocalSeedStatus, startLocalSeed, type LocalSeedStatus } from '@/lib/api';
import { statusOf } from '@/lib/errorMessage';
import { escapeSetupHold } from '@/lib/localSeed';
import type { SeedSource } from '@/lib/types';
import { LocalSeedHold, type HoldFailure, type HoldPhase } from '@/components/seed/LocalSeedHold';

const POLL_MS = 2000;
/** How long "Ready" shows before the dashboard opens by itself. */
const READY_HOLD_MS = 1500;
const DEMO = 'local_demo';

/** prefers-reduced-motion: the page then waits for "Go to dashboard" instead
 *  of swapping itself out from under the reader. */
function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function failureOf(s: LocalSeedStatus): HoldFailure {
  return {
    error: s.error || 'The sample data could not be created.',
    detail: s.error_detail ?? null,
    attempt: typeof s.attempt === 'number' ? s.attempt : null,
    retryAt: s.retry_in_s === undefined ? undefined : s.retry_in_s === null ? null : Date.now() + s.retry_in_s * 1000,
  };
}

/**
 * #715: the hold screen a NEW account waits on after signing in to a
 * developer's local stack, while the backend copies the sample dataset onto
 * it (services/local_seed_watcher.py). Polls GET /api/auth/local-seed every
 * 2 s and draws the shared seed components (LocalSeedHold;
 * docs/design/seed-unification.md):
 *
 * - `pending`: the stages, all to do ("Waiting to start");
 * - `seeding`: the stages, the current one in progress, with elapsed time;
 * - `ready`: the context re-reads /me (the seed completed onboarding
 *   server-side), a brief "Ready" with what was added, then the dashboard
 *   (with prefers-reduced-motion it waits for "Go to dashboard");
 * - `failed`: the backend's sentence, the raw error behind Show details, the
 *   attempt and the next automatic retry, "Retry now" (POST `local_demo`)
 *   and "Continue without sample data" (/onboarding). Polling goes on: the
 *   backend retries a failed seed on a backoff, so a later `ready` still moves
 *   on; through a retry the way out stays on screen.
 *
 * A 404 means the backend is not local, so there is nothing to wait for —
 * straight on to /onboarding; a 401 means no session — back to the landing
 * page. Anything else (a restarting dev backend) just keeps polling.
 *
 * Rendered bare, outside (shell): no middleware gate and no onboarding bounce
 * applies here, and the post-sign-in routing (lib/localSeed.ts) only sends
 * accounts here when the backend said to.
 */
export default function SettingUpPage() {
  const router = useRouter();
  const { refreshProfile, markOnboarded, userName } = useUser();
  const [phase, setPhase] = useState<HoldPhase>('pending');
  const [status, setStatus] = useState<LocalSeedStatus | null>(null);
  const [failure, setFailure] = useState<HoldFailure | null>(null);
  const [sources, setSources] = useState<SeedSource[] | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const [autoContinue, setAutoContinue] = useState(true);
  const done = useRef(false);

  const goDashboard = useCallback(() => {
    done.current = true;
    router.replace('/dashboard');
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const onReady = async (s: LocalSeedStatus) => {
      // Re-read /api/auth/me so the context matches the seeded account.
      await refreshProfile();
      // `ready` means the seed completed onboarding: the shell's onboarding
      // gate must not act on an older /me answer if that re-read failed.
      markOnboarded();
      if (cancelled) return;
      setStatus(s);
      setPhase('ready');
      if (prefersReducedMotion()) {
        setAutoContinue(false);
        return;
      }
      timer = setTimeout(() => { if (!cancelled && !done.current) goDashboard(); }, READY_HOLD_MS);
    };

    const poll = async () => {
      try {
        const s = await getLocalSeedStatus();
        if (cancelled) return;
        if (s.state === 'ready') {
          await onReady(s);
          return;
        }
        setStatus(s);
        if (s.state === 'failed') setFailure(failureOf(s));
        setPhase(s.state);
      } catch (err) {
        if (cancelled) return;
        const code = statusOf(err);
        if (code === 404) {
          router.replace('/onboarding');
          return;
        }
        if (code === 401) {
          router.replace('/');
          return;
        }
      }
      timer = setTimeout(poll, POLL_MS);
    };

    void poll();
    getLocalSeedSources()
      .then((r) => { if (!cancelled) setSources(r.sources); })
      .catch(() => { /* the card is a nicety: the stages still show */ });
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const retry = async () => {
    setRetrying(true);
    setRetryNote(null);
    try {
      await startLocalSeed(DEMO);
      setPhase('seeding');
      setStatus((s) => ({ ...(s ?? {}), state: 'seeding', stage: undefined, started_at: new Date().toISOString(), source: DEMO }));
    } catch (err) {
      setRetryNote(statusOf(err) === 409
        ? 'A run is already going; this page follows it.'
        : "Couldn't start a retry. The backend may be restarting; it keeps trying on its own.");
    } finally {
      setRetrying(false);
    }
  };

  const key = status?.source ?? DEMO;
  const source = sources?.find((s) => s.key === key) ?? null;

  return (
    <LocalSeedHold
      phase={phase}
      status={status}
      source={source}
      accountName={userName}
      failure={failure}
      retrying={retrying}
      retryNote={retryNote}
      autoContinue={autoContinue}
      onRetry={() => void retry()}
      onContinue={() => { escapeSetupHold(); router.push('/onboarding'); }}
      onDashboard={goDashboard}
    />
  );
}
