// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MIDDLE } from './drawing';
import { CHEER } from './poses/cheer';
import { STAND } from './poses/stand';
import { WAVE } from './poses/wave';
import { Squirrel, frameOf } from './Squirrel';

afterEach(cleanup);

const BOTH = { wave: WAVE, cheer: CHEER };
const shown = (svg: Element) => [...svg.querySelectorAll('[data-pose]')].filter((g) => g.getAttribute('visibility') !== 'hidden').map((g) => g.getAttribute('data-pose'));

describe('Squirrel', () => {
  it('is decorative: hidden from a screen reader', () => {
    render(<Squirrel pose="stand" poses={{ stand: STAND }} />);
    expect(screen.getByTestId('squirrel')).toHaveAttribute('aria-hidden', 'true');
  });

  it('takes the pointer, or — without `reacts` — none at all', () => {
    const { rerender } = render(<Squirrel pose="stand" poses={{ stand: STAND }} />);
    const svg = screen.getByTestId('squirrel');
    expect(svg).toHaveClass('cursor-pointer');
    expect(svg).not.toHaveClass('pointer-events-none');
    rerender(<Squirrel pose="stand" poses={{ stand: STAND }} reacts={false} />);
    expect(svg).toHaveClass('pointer-events-none');
    expect(svg).not.toHaveClass('cursor-pointer');
  });

  it('draws every pose it may show and shows one', () => {
    const { rerender } = render(<Squirrel pose="wave" poses={BOTH} />);
    const svg = screen.getByTestId('squirrel');
    expect(svg.querySelectorAll('[data-pose]')).toHaveLength(2);
    expect(shown(svg)).toEqual(['wave']);
    rerender(<Squirrel pose="cheer" poses={BOTH} />);
    expect(shown(svg)).toEqual(['cheer']);
    expect(svg.dataset.state).toBe('cheer');
  });

  it('groups the parts that move, each about its own point', () => {
    render(<Squirrel pose="wave" poses={{ wave: WAVE }} />);
    const pose = screen.getByTestId('squirrel').querySelector('[data-pose="wave"]')!;
    for (const part of ['hop', 'breathe', 'tail', 'eyes', 'sprout', 'arm-right', 'shadow']) {
      const el = pose.querySelector<SVGElement>(`[data-sq="${part}"]`);
      expect(el, part).not.toBeNull();
      expect(el!.style.transformOrigin, part).toMatch(/px .*px/);
    }
    // The eyes and their shine close together.
    expect(pose.querySelector('[data-sq="eyes"]')!.children).toHaveLength(2);
  });

  it('cuts a moving arm out of the fur with a mask of its own', () => {
    render(
      <>
        <Squirrel pose="cheer" poses={{ cheer: CHEER }} />
        <Squirrel pose="cheer" poses={{ cheer: CHEER }} />
      </>,
    );
    const masks = [...document.querySelectorAll('mask')].map((m) => m.id);
    expect(new Set(masks).size).toBe(2);
    for (const id of masks) expect(document.querySelector(`path[mask="url(#${id})"]`)).not.toBeNull();
  });

  it('frames every pose it may show, standing on the bottom edge; centred, on its body', () => {
    const [x, y, w, h] = frameOf([WAVE, CHEER]);
    for (const box of [...WAVE.parts, ...CHEER.parts].map((l) => l.box)) {
      expect(box[0]).toBeGreaterThanOrEqual(x);
      expect(box[2]).toBeLessThanOrEqual(x + w);
      expect(box[1]).toBeGreaterThanOrEqual(y);
    }
    expect(y + h).toBeCloseTo(1204, 0);
    const [cx, , cw] = frameOf([WAVE, CHEER], true);
    expect(cx + cw / 2).toBeCloseTo(MIDDLE, 5);
  });
});
