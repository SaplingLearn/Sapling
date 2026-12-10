import { describe, expect, it } from 'vitest';
import { EXAM_2_ID, SYLLABUS_DATES } from '@/lib/landing/features/calendar';
import { BATCHES, CALENDAR_REEL, CLOSE_UPLOAD, LAND, OPEN_EXAM, READ_SYLLABUS, SHOTS, landingBatches } from './reel';

/** Every act in the reel with its time from the reel's start (after the fade in). */
function timeline() {
  let at = 0;
  return SHOTS.flatMap((shot) => {
    at += shot.move;
    const acts = (shot.acts ?? []).map((a) => ({ ...a, t: at + a.at, shot }));
    at += shot.hold;
    return acts;
  });
}

describe('the calendar recording', () => {
  it('lasts about twelve and a half seconds', () => {
    expect(CALENDAR_REEL.length).toBeGreaterThan(11);
    expect(CALENDAR_REEL.length).toBeLessThan(14);
  });

  it('acts inside each shot it belongs to', () => {
    for (const shot of SHOTS) for (const a of shot.acts ?? []) expect(a.at).toBeLessThanOrEqual(shot.hold);
  });

  it('imports, reads, closes the upload, shows the month, lands every date, then opens Exam 2 in the Agenda', () => {
    const names = timeline().map((a) => a.click ?? a.call);
    const order = [
      'calendar-empty-import',
      READ_SYLLABUS,
      CLOSE_UPLOAD,
      'calendar-view-month',
      ...BATCHES.map((_, i) => `${LAND}${i}`),
      'calendar-view-agenda',
      OPEN_EXAM,
    ];
    expect(names).toEqual(order);
    const times = timeline().map((a) => a.t);
    expect([...times].sort((x, y) => x - y)).toEqual(times);
  });

  it('holds on the full month, and on the opened exam long enough to read it', () => {
    const acts = timeline();
    const lastLand = acts.filter((a) => a.call?.startsWith(LAND)).at(-1)!;
    const agenda = acts.find((a) => a.click === 'calendar-view-agenda')!;
    expect(agenda.t - lastLand.t).toBeGreaterThanOrEqual(1);
    const open = acts.find((a) => a.call === OPEN_EXAM)!;
    expect(open.shot.hold - open.at).toBeGreaterThanOrEqual(2.5);
  });

  it('lands the weeks before October at once, October date by date, then the rest', () => {
    const batches = landingBatches(SYLLABUS_DATES);
    expect(batches.flat()).toEqual(SYLLABUS_DATES.map((a) => a.id));
    const october = SYLLABUS_DATES.filter((a) => a.due_date?.startsWith('2026-10'));
    expect(batches.slice(1, -1)).toEqual(october.map((a) => [a.id]));
    expect(october.map((a) => a.id)).toContain(EXAM_2_ID);
  });
});
