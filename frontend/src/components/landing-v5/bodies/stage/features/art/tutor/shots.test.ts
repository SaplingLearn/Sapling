import { describe, expect, it } from 'vitest';
import { FADE } from '../recording/reel';
import { REPLY_MS, SEND, STREAM_TICK_MS, TUTOR_ACTS, TUTOR_REEL, TUTOR_SHOTS, TYPE_MS, TYPE_TICK_MS } from './shots';

/** Every act with the second of the reel it runs at. */
const timeline = () => {
  const out: { t: number; name: string }[] = [];
  let start = FADE;
  for (const shot of TUTOR_SHOTS) {
    for (const a of shot.acts ?? []) out.push({ t: start + shot.move + a.at, name: a.click ?? a.call ?? '' });
    start += shot.move + shot.hold;
  }
  return out;
};
const at = (name: string, nth = 0) => timeline().filter((a) => a.name === name)[nth].t;
/** A typed line or a streamed reply is done within its time and one tick. */
const typed = (ms: number) => (ms + TYPE_TICK_MS) / 1000;
const streamed = (ms: number) => (ms + STREAM_TICK_MS) / 1000;

describe('the tutor recording', () => {
  it('lasts about fourteen seconds', () => {
    expect(TUTOR_REEL.length).toBeGreaterThan(12);
    expect(TUTOR_REEL.length).toBeLessThan(15);
  });

  it('never scrolls the screen: the chat log moves itself', () => {
    expect(TUTOR_SHOTS.every((s) => s.to === null)).toBe(true);
  });

  it('plays the story in order', () => {
    expect(timeline().map((a) => a.name)).toEqual([
      TUTOR_ACTS.typeQuestion, SEND, TUTOR_ACTS.search, TUTOR_ACTS.found, TUTOR_ACTS.source, TUTOR_ACTS.reply,
      TUTOR_ACTS.typeAnswer, SEND, TUTOR_ACTS.followUp,
    ]);
  });

  it('sends each line only once it is typed', () => {
    expect(at(TUTOR_ACTS.typeQuestion) + typed(TYPE_MS.question)).toBeLessThan(at(SEND, 0));
    expect(at(TUTOR_ACTS.typeAnswer) + typed(TYPE_MS.answer)).toBeLessThan(at(SEND, 1));
  });

  it('opens the source once the search is done, and finishes the reply before the answer is typed', () => {
    expect(at(TUTOR_ACTS.source)).toBeGreaterThan(at(TUTOR_ACTS.found));
    expect(at(TUTOR_ACTS.reply) + streamed(REPLY_MS.reply)).toBeLessThan(at(TUTOR_ACTS.typeAnswer));
  });

  it('finishes the follow-up and holds it before the fade', () => {
    expect(at(TUTOR_ACTS.followUp) + streamed(REPLY_MS.followUp) + 1.2).toBeLessThan(TUTOR_REEL.length - FADE);
  });
});
