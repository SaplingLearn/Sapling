// @vitest-environment jsdom
/**
 * The journal front's stories with the titles a team post can really have:
 * up to 200 characters (the backend's limit), and long single words in the
 * rail's narrow column beside its picture on a phone.
 */
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Post } from '@/lib/landing/content';
import { LeadStory, SideStory } from './Stories';

afterEach(cleanup);

const post = (over: Partial<Post>): Post => ({
  tag: 'Release',
  date: '01 Dec 2026',
  title: 'The tutor teaches before it answers',
  time: '2 min',
  excerpt: 'One line.',
  art: { kind: 'motif', motif: 'graph' },
  slug: 'the-tutor-teaches',
  ...over,
});

describe('a journal story’s title', () => {
  it('breaks a word wider than its column, so it never runs off a phone’s screen', () => {
    // 140 px is the rail's text column on a 320 px phone; this word is wider.
    render(<SideStory post={post({ title: 'Diagonalization, Orthogonalization & Eigendecomposition', slug: 'long-words' })} />);
    const title = screen.getByRole('heading', { level: 3 });
    expect(title).toHaveTwStyle({ overflowWrap: 'anywhere' });
    // Its column may shrink under the word, or the break could never happen.
    expect(title.parentElement).toHaveTwStyle({ minWidth: '0px' });
  });

  it('holds the lead’s title to the same rule', () => {
    render(<LeadStory post={post({ title: 'Internationalization', slug: 'lead' })} />);
    expect(screen.getByRole('heading', { level: 3 })).toHaveTwStyle({ overflowWrap: 'anywhere' });
  });

  it('names its link, whatever its length, with the tag and date as the description', () => {
    const title = 'Everything we changed in Sapling this semester, why we changed it, and what we are still unsure about going into finals week, in one very long headline that reaches the limit the journal allows for a title';
    render(<SideStory post={post({ title, slug: 'limit' })} />);
    const link = screen.getByRole('link', { name: title });
    expect(link.getAttribute('href')).toBe('/news/limit');
    expect(document.getElementById(link.getAttribute('aria-describedby')!)?.textContent).toBe('Release·01 Dec 2026');
  });
});
