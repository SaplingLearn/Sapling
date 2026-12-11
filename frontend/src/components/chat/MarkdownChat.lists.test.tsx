// @vitest-environment jsdom

import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownChat } from './MarkdownChat';

// A flashcard back like "1000. Working: …" is markdown for a list that starts
// at 1000. The list kept no `start` and no marker, so the answer itself
// vanished; a reply's lists keep both.
describe('lists keep their numbers', () => {
  it('an ordered list keeps its start', () => {
    const { container } = render(<MarkdownChat profile="inert">{'1000. Working: 1100 AND 1010, bit by bit.'}</MarkdownChat>);
    const ol = container.querySelector('ol')!;
    expect(ol.getAttribute('start')).toBe('1000');
    expect(ol.textContent).toContain('Working');
  });

  it('a list from 1 needs no start', () => {
    const { container } = render(<MarkdownChat profile="rich">{'1. one\n2. two'}</MarkdownChat>);
    expect(container.querySelector('ol')!.getAttribute('start')).toBeNull();
  });
});
