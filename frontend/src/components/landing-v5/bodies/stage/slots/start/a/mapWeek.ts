/**
 * Which week the map stop is showing (0..2, lib/landing/slots/start-a/views
 * MAP_WEEKS), shared so the day written beside the frame follows the week
 * pictured. The map's view (./views/MapStop) moves it; the rule and the
 * stack read it. One map is mounted at a time (the wide frame or a phone's).
 */
import { useSyncExternalStore } from 'react';
import { MAP_WEEKS } from '@/lib/landing/slots/start-a/term';
import { dayOf } from '@/lib/landing/slots/start-a/stops';

export const LAST_WEEK = MAP_WEEKS.length - 1;
/** The day each week ends on, as written beside the frame. */
export const MAP_DAYS = MAP_WEEKS.map(dayOf);

let week = LAST_WEEK;
const listeners = new Set<() => void>();

export function setMapWeek(next: number) {
  if (next === week) return;
  week = next;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** The week the map shows; the last until a map moves it. */
export const useMapWeek = () => useSyncExternalStore(subscribe, () => week, () => LAST_WEEK);

/** The day written beside a stop's frame: the map's follows its week. */
export function useStopDay(stop: { key: string; day: string }): string {
  const shown = useMapWeek();
  return stop.key === 'map' ? MAP_DAYS[shown] : stop.day;
}
