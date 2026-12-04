// @vitest-environment jsdom
/**
 * The desk's crops, rendered for real (screens variant b): every piece a
 * crop leaves out is left out by an arbitrary variant on its root
 * (an ampersand-underscore variant with `:hidden`). jsdom applies no stylesheet, so this holds the
 * other half: each of those selectors still finds the piece in the app's
 * own markup (a renamed test id or label would otherwise let it back into
 * the picture), and the pieces are the ones meant.
 */
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { Crop } from './crops';
import type { WindowId } from './layout';

afterEach(cleanup);

/** The selectors behind a root's hiding classes (Tailwind reads an
 *  underscore as a space). */
function hidden(root: Element): string[] {
  return root.className
    .split(' ')
    .filter((c) => c.endsWith(']:hidden') && c.includes('[&'))
    .map((c) => c.slice(c.indexOf('[&') + 2, -']:hidden'.length).replace(/_/g, ' ').trim());
}

const MEANT: Record<WindowId, string[]> = {
  calendar: ['Import syllabus', 'At a glance', 'This week', 'Later'],
  study: ['Add exam or deadline', 'Upcoming deadlines', 'Highlight these on the roadmap'],
  grades: ['Edit Weights', 'Letter scale', 'Need', 'Jump to Quizzes assignments'],
  cards: ['Click or press Space to reveal'],
  guide: ['Most room', 'Exam prep'],
  library: [],
};

describe('the desk’s crops', () => {
  it.each(Object.keys(MEANT) as WindowId[])('the %s crop still finds every piece it leaves out', (id) => {
    const { container } = render(<Crop id={id} store={THREAD_START_MASTERY} />);
    const roots = [container.firstElementChild!, ...container.firstElementChild!.querySelectorAll(':scope > div')];
    const found: Element[] = [];
    for (const root of roots) {
      for (const sel of hidden(root)) {
        const hits = [...root.querySelectorAll(sel.startsWith('>') ? `:scope ${sel}` : sel)];
        expect(hits.length, `${id}: ${sel}`).toBeGreaterThan(0);
        found.push(...hits);
      }
    }
    const words = found.map((e) => `${e.textContent ?? ''} ${e.getAttribute('aria-label') ?? ''} ${e.getAttribute('title') ?? ''}`).join(' | ');
    for (const w of MEANT[id]) expect(words, `${id} leaves out “${w}”`).toContain(w);
  });
});
