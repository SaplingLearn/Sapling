// @vitest-environment jsdom
/**
 * The stacked page's frames on a phone: the markup the Ask crop and the
 * Check tightening read (stackedFrames ASK_CROP, CHECK_TIGHT), held to the
 * app's own components, so a change in the chat panel or the question screen
 * that would silently undo the crop fails here; and the tail's seam the
 * page sets (seams.ts).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THREAD_START_MASTERY, resetThreadMastery } from '@/lib/landing/thread';

vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => true }));

import { ASK_CROP, AskFrame, CHECK_TIGHT, CheckFrame } from './stackedFrames';
import { useStageQuiz } from './useStageQuiz';
import { HALF_SEAMS } from './seams';

afterEach(() => {
  cleanup();
  resetThreadMastery();
});

function Check() {
  const state = useStageQuiz(THREAD_START_MASTERY);
  return <CheckFrame check={{ quiz: state, recording: null, take: () => {} }} growId="loop-grow" />;
}

describe('the phone’s Ask crop', () => {
  it('reads the chat panel as it is: turns in the log’s column, a student’s turn self-end, the composer after the log', async () => {
    render(<AskFrame />);
    const crop = await screen.findByTestId('landing-stage-ask-crop');
    expect(crop.className).toBe(ASK_CROP);
    // The live panel and its unseen finished copy: the selectors meet both.
    const logs = [...crop.querySelectorAll<HTMLElement>('[role=log]')];
    expect(logs).toHaveLength(2);
    for (const log of logs) {
      const lines = [...log.firstElementChild!.children];
      const students = lines.filter((l) => l.classList.contains('self-end'));
      expect(students.length).toBeGreaterThan(1);
      // What the crop keeps of the finished session: the last question, then
      // the reply that plays.
      const kept = lines.slice(lines.indexOf(students[students.length - 1]));
      expect(kept.map((l) => l.classList.contains('self-end'))).toEqual([true, false]);
      expect(kept[1].classList.contains('self-start')).toBe(true);
      expect(log.nextElementSibling?.querySelector('textarea, input')).toBeTruthy();
      expect(log.nextElementSibling?.nextElementSibling).toBeNull();
    }
    // The title row, in each copy; and no mode row (the app's tutor has none).
    expect(crop.textContent?.match(/Recorded session/g)).toHaveLength(2);
    expect(crop.querySelectorAll('[role=group]')).toHaveLength(0);
  });
});

describe('the phone’s Check', () => {
  it('reads the question screen as it is: the footer the column’s last child, with an empty placeholder; answer rows radios in a radiogroup', async () => {
    render(<Check />);
    const tight = await screen.findByTestId('landing-stage-check-tight');
    expect(tight.className).toBe(CHECK_TIGHT);
    const footer = tight.querySelector('[data-testid=landing-quiz-screen] > div > div:last-child')!;
    expect(footer.querySelector('[data-testid=landing-quiz-primary]')).toBeTruthy();
    expect(footer.querySelector('nav')).toBeTruthy();
    expect([...footer.children].filter((c) => c.tagName === 'SPAN' && c.childNodes.length === 0)).toHaveLength(1);
    expect(tight.querySelectorAll('[role=radiogroup] > [role=radio]')).toHaveLength(4);
    // The standing line, the quiz's honesty, is still said.
    expect(screen.getByTestId('landing-quiz-standing').textContent).toContain('It moves when the quiz is submitted.');
  });

  it('sets only variables the question screen reads', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/components/quiz/question/question.css'), 'utf8');
    for (const name of CHECK_TIGHT.match(/--quiz-q-[a-z-]+/g) ?? []) expect(css).toContain(`var(${name})`);
  });
});

describe('class names in arbitrary variants', () => {
  it('never name a class with an underscore (Tailwind would read it as a space)', () => {
    for (const classes of [ASK_CROP, CHECK_TIGHT]) expect(classes).not.toMatch(/\.[\w-]*__/);
  });
});

describe('the tail’s seams', () => {
  it('give half the seam at each side of a plain section', () => {
    expect(HALF_SEAMS).toContain('sm:pt-[clamp(48px,_8.5vh,_100px)]');
    expect(HALF_SEAMS).toContain('sm:pb-[clamp(48px,_8.5vh,_100px)]');
    expect(HALF_SEAMS).toContain('max-sm:pt-[clamp(36px,_6vh,_72px)]');
    expect(HALF_SEAMS).toContain('max-sm:pb-[clamp(36px,_6vh,_72px)]');
  });
});
