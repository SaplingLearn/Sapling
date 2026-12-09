// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '@/components/ToastProvider';
import { FlashcardsRecording, FLASHCARDS_LABEL, perform } from './FlashcardsRecording';
import { SHOTS } from './script';

afterEach(cleanup);

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const draw = () => render(<ToastProvider><FlashcardsRecording playing={false} /></ToastProvider>);

/** The recorded page (inside the picture) and its pointer. */
function parts() {
  const page = document.querySelector<HTMLElement>('[data-rec-top]')!.parentElement!;
  const hand = page.querySelector<HTMLElement>('svg')!.parentElement;
  return { page, hand };
}

describe('the Flashcards card recording', () => {
  it('is one inert picture, on the Flashcards home of MA 242', () => {
    draw();
    const picture = screen.getByRole('img', { name: FLASHCARDS_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Flashcards');
    expect(byTestId('flashcards-figure-cards')?.textContent).toContain('18');
    expect(byTestId('flashcards-deck-auto:due')?.textContent).toContain('Due today');
    expect(byTestId('flashcards-deck-sample-set-exam-2')?.textContent).toContain('Exam in 3 days');
  });

  it('plays its script through the app’s own home and review to the deck’s end', async () => {
    const storage = { local: localStorage.length, session: sessionStorage.length };
    draw();
    const { page, hand } = parts();
    for (const shot of SHOTS) {
      for (const a of shot.acts ?? []) {
        await act(async () => perform(page, hand, a.call!));
      }
      if (shot === SHOTS[2]) expect(byTestId('flashcards-deck-name')?.textContent).toBe('Due today');
    }
    expect(byTestId('flashcards-summary')).not.toBeNull();
    expect(byTestId('flashcards-tally-easy')?.textContent).toContain('2');
    expect(byTestId('flashcards-tally-hard')?.textContent).toContain('1');
    expect(byTestId('flashcards-tally-forgot')?.textContent).toContain('1');
    expect(screen.getByRole('button', { name: 'Review the 2 you missed' })).not.toBeNull();
    // Nothing kept on this device.
    expect({ local: localStorage.length, session: sessionStorage.length }).toEqual(storage);
  });

  it('turns a card over before it can be rated, and moves on when it is', async () => {
    draw();
    const { page, hand } = parts();
    await act(async () => perform(page, hand, 'play'));
    expect(byTestId('flashcards-card')?.dataset.flipped).toBe('false');
    await act(async () => perform(page, hand, 'rate:easy'));
    expect(screen.getByText('Card 1 of 4')).not.toBeNull();
    await act(async () => perform(page, hand, 'flip'));
    expect(byTestId('flashcards-card')?.dataset.flipped).toBe('true');
    await act(async () => perform(page, hand, 'rate:easy'));
    expect(screen.getByText('Card 2 of 4')).not.toBeNull();
    expect(byTestId('flashcards-topic')?.textContent).toBe('Determinants');
  });
});
