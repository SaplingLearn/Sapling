/**
 * The tour's live pages, each its own chunk, by kind: the loader (so a page
 * can be fetched before it is shown) and the component the pane mounts.
 * Every page takes `onReady`, told once it has something to show.
 */
import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import type { PageKind } from '@/lib/landing/slots/screens-a/pages';

export type LivePage = ComponentType<{ onReady: () => void }>;

export const LOADERS: Record<PageKind, () => Promise<LivePage>> = {
  dashboard: () => import('./DashboardPage').then((m) => m.DashboardPage),
  tutor: () => import('./TutorPage').then((m) => m.TutorPage),
  study: () => import('./StudyHubPage').then((m) => m.StudyHubPage),
  library: () => import('./LibraryPage').then((m) => m.LibraryPage),
  calendar: () => import('./CalendarPage').then((m) => m.CalendarPage),
  grades: () => import('./GradesPage').then((m) => m.GradesPage),
};

const none = () => null;

export const LIVE_PAGES: Record<PageKind, LivePage> = {
  dashboard: dynamic(LOADERS.dashboard, { ssr: false, loading: none }),
  tutor: dynamic(LOADERS.tutor, { ssr: false, loading: none }),
  study: dynamic(LOADERS.study, { ssr: false, loading: none }),
  library: dynamic(LOADERS.library, { ssr: false, loading: none }),
  calendar: dynamic(LOADERS.calendar, { ssr: false, loading: none }),
  grades: dynamic(LOADERS.grades, { ssr: false, loading: none }),
};

/** Fetch a page's chunk before it is shown. */
export function prefetchPage(kind: PageKind) {
  void LOADERS[kind]();
}
