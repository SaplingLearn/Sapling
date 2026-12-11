// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTE_CONCEPTS, NOTE_START, NOTE_SUMMARY } from '@/lib/landing/features/notes';
import { NOTES_LABEL, NotesRecording } from './NotesRecording';

function motion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

beforeEach(() => motion(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('NotesRecording', () => {
  it('is one picture, named, with the Notetaker’s own panes on the empty note', () => {
    render(<NotesRecording playing={false} />);
    const picture = screen.getByRole('img', { name: NOTES_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
    expect(screen.getByDisplayValue(NOTE_START.title)).toBeTruthy();
    expect((picture.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(screen.getByText('Linked concepts')).toBeTruthy();
    expect(screen.queryAllByTestId('note-concept')).toHaveLength(0);
    expect(screen.getByText('Linear Algebra')).toBeTruthy();
  });

  it('answers a press on a Sapling action as the page does: the button says it is busy', () => {
    render(<NotesRecording playing={false} />);
    fireEvent.click(screen.getByTestId('note-extract'));
    expect(screen.getByTestId('note-extract').textContent).toContain('Extracting…');
    expect((screen.getByTestId('note-summarize') as HTMLButtonElement).disabled).toBe(true);
  });

  it('stands at its last frame under reduced motion', () => {
    motion(true);
    render(<NotesRecording playing={false} />);
    expect(screen.getAllByTestId('note-concept').map((row) => row.textContent)).toEqual(
      NOTE_CONCEPTS.map((c) => expect.stringContaining(c.name)),
    );
    expect(screen.getByTestId('note-summary').textContent).toContain(NOTE_SUMMARY);
  });
});
