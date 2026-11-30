import type { GraphMasteryEvent } from "@/lib/types";

export type MasteryPulses = ReadonlyMap<string, GraphMasteryEvent>;

export function newMasteryPulses(
  events: readonly GraphMasteryEvent[],
  since: number,
  now: number,
): MasteryPulses {
  const changes = new Map<string, GraphMasteryEvent>();
  for (const event of events) {
    const time = Date.parse(event.created_at);
    if (!(time > since && time <= now) || !Number.isFinite(event.delta) || event.delta === 0) continue;
    const previous = changes.get(event.node_id);
    if (!previous || time > Date.parse(previous.created_at)) changes.set(event.node_id, event);
  }
  return changes;
}

/** First visits show today's changes. Later visits show changes since the
 * last successful graph load for this account and semester. */
export function progressCursor(account: string, semester: string, now: Date) {
  const key = `sapling.graph-progress:${JSON.stringify([account, semester])}`;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  try {
    const raw = window.localStorage.getItem(key);
    const time = Number(raw);
    return { key, since: raw && Number.isFinite(time) && time <= now.getTime() ? time : today - 1 };
  } catch {
    return { key, since: today - 1 };
  }
}
