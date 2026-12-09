import { describe, expect, it } from 'vitest';
import { FLASHCARDS_RATINGS } from '@/lib/landing/features/flashcards';
import { CARD_HOLD, REEL, REVIEW, SETS, SHOTS, TOP, stepOf } from './script';

const calls = (i: number) => (SHOTS[i].acts ?? []).map((a) => a.call);

describe('the Flashcards recording’s script', () => {
  it('runs about fifteen seconds, fades included', () => {
    expect(REEL.length).toBeGreaterThan(12);
    expect(REEL.length).toBeLessThan(16.5);
  });

  it('clicks nothing by test id: every act is a step the recording knows', () => {
    for (const shot of SHOTS) {
      for (const a of shot.acts ?? []) {
        expect(a.click).toBeUndefined();
        expect(stepOf(a.call ?? ''), a.call).not.toBeNull();
      }
    }
    expect(stepOf('rate:never')).toBeNull();
    expect(stepOf('jump')).toBeNull();
  });

  it('plays each shot’s acts in order, each inside its hold with room to spare', () => {
    // A frame can come late; an act in a hold's last moment could be passed
    // over by the next shot.
    for (const shot of SHOTS) {
      const at = (shot.acts ?? []).map((a) => a.at);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      for (const t of at) expect(t).toBeLessThanOrEqual(shot.hold - 0.12);
    }
  });

  it('opens on the home, scrolls to the decks and plays Due today', () => {
    expect(SHOTS[0].to).toBeNull();
    expect(SHOTS[1].to).toBe(SETS);
    expect(calls(1)).toEqual(['aim:play', 'press:play', 'play']);
  });

  it('turns over and rates each due card, in the recorded ratings', () => {
    const cards = SHOTS.slice(2, 2 + FLASHCARDS_RATINGS.length);
    expect(cards[0].to).toBe(REVIEW);
    expect(cards[0].move).toBe(0);
    cards.forEach((shot, i) => {
      const rating = FLASHCARDS_RATINGS[i];
      expect(shot.hold).toBe(CARD_HOLD);
      expect(calls(2 + i)).toEqual(['aim:card', 'press:card', 'flip', `aim:${rating}`, `press:${rating}`, `rate:${rating}`]);
    });
    expect(FLASHCARDS_RATINGS).toEqual(['easy', 'easy', 'hard', 'forgot']);
  });

  it('ends on the summary, seen from the page’s top', () => {
    const last = SHOTS[SHOTS.length - 1];
    expect(SHOTS).toHaveLength(2 + FLASHCARDS_RATINGS.length + 1);
    expect(last.to).toBe(TOP);
    expect(calls(SHOTS.length - 1)).toEqual(['aim:rest']);
  });

  it('fades in on the home’s top and out at the summary', () => {
    expect(REEL.at(0)).toMatchObject({ shot: 0, fade: 0 });
    expect(REEL.at(REEL.length - 0.05)).toMatchObject({ shot: SHOTS.length - 1 });
    expect(REEL.at(REEL.length - 0.05).fade).toBeLessThan(1);
  });
});
