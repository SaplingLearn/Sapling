import { describe, expect, it } from 'vitest';
import { NOTE_BODY, NOTE_CONCEPTS, NOTE_SUMMARY, NOTE_WORDS } from '@/lib/landing/features/notes';
import { FADE } from '../recording/reel';
import { NOTES_ACT, NOTES_BUTTON, NOTES_REEL, NOTES_SHOTS } from './reel';
import { done, fresh, noteOf, step, type Take } from './take';

/** Every act in reel order, with its time from the reel's start. */
const timeline = () => {
  let t = FADE;
  return NOTES_SHOTS.flatMap((shot) => {
    t += shot.move;
    const start = t;
    t += shot.hold;
    return (shot.acts ?? []).map((a) => ({ ...a, t: start + a.at }));
  });
};

const AT = new Date(0);

/** The take after every act, with a click as the page's button would do
 *  it: only while no action runs, and Generate quiz only once the note
 *  has concepts (NoteDetail's `disabled`). */
function play(): { take: Take; seen: Take[] } {
  let take = fresh(AT);
  const seen: Take[] = [];
  for (const a of timeline()) {
    if (a.click) {
      const action = a.click === NOTES_BUTTON.quiz ? 'quiz' : a.click === NOTES_BUTTON.extract ? 'extract' : 'summarize';
      const disabled = take.busy !== null || (action === 'quiz' && take.concepts === 0);
      expect(disabled, `${a.click} is pressed while it is off`).toBe(false);
      take = step(take, { kind: 'press', action });
    }
    if (a.call) take = step(take, { kind: 'act', name: a.call, at: AT });
    seen.push(take);
  }
  return { take, seen };
}

describe('the Notes reel', () => {
  it('runs about fourteen seconds, both fades in', () => {
    expect(NOTES_REEL.length).toBeGreaterThan(12);
    expect(NOTES_REEL.length).toBeLessThan(15);
  });

  it('does every act inside its shot’s hold, in order', () => {
    for (const shot of NOTES_SHOTS) for (const a of shot.acts ?? []) expect(a.at).toBeLessThanOrEqual(shot.hold);
    const times = timeline().map((a) => a.t);
    expect(times).toEqual([...times].sort((x, y) => x - y));
  });

  it('types the whole note, a word per act, before the autosave sends it', () => {
    const acts = timeline();
    const words = acts.filter((a) => a.call === NOTES_ACT.word);
    expect(words).toHaveLength(NOTE_WORDS.length);
    expect(NOTE_WORDS.join('')).toBe(NOTE_BODY);
    const saving = acts.find((a) => a.call === NOTES_ACT.saving)!;
    expect(saving.t).toBeGreaterThan(words[words.length - 1].t);
  });

  it('presses each Sapling action once, only while it is on, and ends with the quiz building', () => {
    const { take, seen } = play();
    expect(timeline().filter((a) => a.click).map((a) => a.click)).toEqual([NOTES_BUTTON.extract, NOTES_BUTTON.summarize, NOTES_BUTTON.quiz]);
    expect(seen.some((s) => s.busy === 'extract')).toBe(true);
    expect(seen.some((s) => s.busy === 'summarize')).toBe(true);
    expect(take).toMatchObject({ words: NOTE_WORDS.length, save: 'saved', concepts: NOTE_CONCEPTS.length, summary: NOTE_SUMMARY, busy: 'quiz' });
  });

  it('ends where the still stands, but for the quiz under way', () => {
    expect({ ...play().take, busy: null }).toEqual(done(AT));
  });
});

describe('the take', () => {
  it('starts as an empty note with nothing linked', () => {
    const note = noteOf(fresh(AT));
    expect(note.body).toBe('');
    expect(note.linkedConcepts).toEqual([]);
    expect(note.lastSummary).toBeNull();
  });

  it('runs one action at a time, as the page does', () => {
    const busy = step(fresh(AT), { kind: 'press', action: 'extract' });
    expect(step(busy, { kind: 'press', action: 'summarize' }).busy).toBe('extract');
  });

  it('links the sample semester’s concepts at their tiers', () => {
    expect(NOTE_CONCEPTS.map((c) => [c.name, c.mastery])).toEqual([
      ['Eigenvalues', 'struggling'],
      ['Determinants', 'learning'],
      ['Null space', 'unexplored'],
    ]);
  });

  it('starts over on a restart', () => {
    expect(step(done(AT), { kind: 'restart', at: AT })).toEqual(fresh(AT));
  });
});
