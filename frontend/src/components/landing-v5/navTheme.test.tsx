// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAV_LINE, useNavDark } from './navTheme';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Probe() {
  return <output data-testid="dark">{String(useNavDark())}</output>;
}

/** A ground from `top` to `bottom` in the window. */
function ground(top: number, bottom: number, dark: boolean) {
  const el = document.createElement('div');
  if (dark) el.dataset.band = 'dark';
  el.getBoundingClientRect = () => ({ top, bottom, height: bottom - top }) as DOMRect;
  document.body.append(el);
  return el;
}

const scrolled = () =>
  act(() => {
    // Run at once, and hand back no handle: the hook reads a handle as a
    // read still to come.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => (run(0), 0));
    window.dispatchEvent(new Event('scroll'));
  });

describe('the bar over the page’s colour bands', () => {
  it('is pale while a dark band is under its row, and dark again past it', () => {
    const band = ground(600, 1400, true);
    ground(0, 600, false);
    render(<Probe />);
    expect(screen.getByTestId('dark').textContent).toBe('false');
    band.getBoundingClientRect = () => ({ top: NAV_LINE - 1, bottom: 800, height: 801 - NAV_LINE }) as DOMRect;
    scrolled();
    expect(screen.getByTestId('dark').textContent).toBe('true');
    band.getBoundingClientRect = () => ({ top: -900, bottom: NAV_LINE - 1, height: 899 + NAV_LINE }) as DOMRect;
    scrolled();
    expect(screen.getByTestId('dark').textContent).toBe('false');
    band.remove();
  });

  it('reads the ground under the row’s own middle where the row is on the page', () => {
    const row = document.createElement('div');
    row.className = 'ld-nav-actions';
    row.getBoundingClientRect = () => ({ top: 30, height: 40 }) as DOMRect;
    document.body.append(row);
    // Under NAV_LINE but not yet under the row's middle (50).
    const band = ground(45, 900, true);
    render(<Probe />);
    expect(screen.getByTestId('dark').textContent).toBe('true');
    band.getBoundingClientRect = () => ({ top: 55, bottom: 900, height: 845 }) as DOMRect;
    scrolled();
    expect(screen.getByTestId('dark').textContent).toBe('false');
    band.remove();
    row.remove();
  });
});
