'use client';

import { useLayoutEffect, useRef, type RefObject } from 'react';
import { flightOf, restPose, routesFor, slotOf, transformOf, type Start } from './stack';

/** The stack is a fan from here up (Tailwind's lg); under it one card shows. */
const FAN = '(min-width: 1024px)';
const REDUCED = '(prefers-reduced-motion: reduce)';
/** Past the window's edge by this much, so a leaning card's corner clears it. */
const CLEAR = 96;

/**
 * Moves the deck when its front card changes (stack.ts has the routes). Each
 * card's resting place is already in its style, so this only plays the way
 * there: where there is no fan, no animation API or the visitor has asked
 * for less motion, the cards are simply in their new places.
 *
 * A change that arrives mid-move starts from wherever each card is.
 */
export function useStackMotion(stage: RefObject<HTMLElement | null>, active: number, count: number) {
  const before = useRef(active);
  const playing = useRef(new Map<HTMLElement, Animation>());

  useLayoutEffect(() => {
    const was = before.current;
    before.current = active;
    const root = stage.current;
    if (was === active || !root) return;
    const moves = playing.current;
    const still = typeof root.animate !== 'function' || !window.matchMedia(FAN).matches || window.matchMedia(REDUCED).matches;
    if (still) {
      moves.forEach((move) => move.cancel());
      moves.clear();
      return;
    }
    const cards = [...root.querySelectorAll<HTMLElement>('[data-card]')];
    const routes = routesFor(count, was, active);
    const box = root.getBoundingClientRect();
    const travel = box.left + box.width / 2 + (cards[0]?.offsetWidth ?? 0) / 2 + CLEAR;

    cards.forEach((card, i) => {
      const running = moves.get(card);
      let from: Start;
      if (running) {
        // Mid-move: the animation still holds the card, so this is where it is.
        const now = getComputedStyle(card);
        from = { transform: now.transform, opacity: Number(now.opacity), z: Number(now.zIndex) || 0 };
        running.cancel();
        moves.delete(card);
      } else {
        const rest = restPose(slotOf(i, was, count), count);
        from = { transform: transformOf(rest), opacity: rest.opacity, z: rest.z };
      }
      const flight = flightOf(routes[i], from, restPose(slotOf(i, active, count), count), travel);
      if (!flight) return;
      const move = card.animate(flight.frames, { duration: flight.duration, delay: flight.delay, fill: 'backwards' });
      moves.set(card, move);
      move.onfinish = () => {
        if (moves.get(card) === move) moves.delete(card);
      };
    });
  }, [stage, active, count]);

  useLayoutEffect(() => {
    const moves = playing.current;
    return () => {
      moves.forEach((move) => move.cancel());
      moves.clear();
    };
  }, []);
}
