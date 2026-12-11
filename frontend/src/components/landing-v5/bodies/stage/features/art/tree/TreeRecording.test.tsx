// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TREE_LABEL, TreeRecording } from './TreeRecording';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }) }));

function motion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduce && query.includes('reduce'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** jsdom lays nothing out: give every element a laptop card's window. */
function sized(w: number, h: number) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(w);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(h);
}

beforeEach(() => motion(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TreeRecording', () => {
  it('is one picture, named, and inert', () => {
    render(<TreeRecording playing={false} />);
    const picture = screen.getByRole('img', { name: TREE_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
  });

  it('draws MA 242 on the app’s own graph, with the stage’s key and bar', () => {
    sized(418, 372);
    render(<TreeRecording playing={false} />);
    expect(screen.getByTestId('feature-tree-graph')).toBeTruthy();
    expect(screen.getByTestId('graph-container')).toBeTruthy();
    expect(screen.getByText('7 concepts in MA 242')).toBeTruthy();
    expect(screen.getByTestId('stage-search')).toBeTruthy();
    expect(screen.queryByTestId('stage-concept-card')).toBeNull();
  });
});
