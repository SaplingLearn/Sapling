/**
 * The journal's post metadata has one source of truth.
 *
 * Before #601 the same six posts were described three times — `POSTS` +
 * `POST_META` (landing), `NEWS_POSTS` (/news), `JOURNAL_ARTICLES` (article
 * pages) — each with its own hand-typed tag, date and read time. They had
 * already drifted: the graph post was tagged `Under the hood` on the landing
 * and `Product` everywhere else, and `/news` printed `6/12/2026` against the
 * article header's `Jun 2026`. Nothing could catch that, because agreement
 * between three literal tables is not a property any of them state.
 *
 * These tests state it. The surfaces are derived from one list (the API's,
 * a fixture here), so most of this holds by construction; the point is that
 * it keeps holding as the derivations change. What the API may send is
 * lib/journal/validate.test.ts's business.
 */
import { describe, expect, it } from 'vitest';

import { JOURNAL_FIXTURES } from '@/test-utils/journalFixtures';
import { ARTICLE_CATEGORIES } from '@/lib/journal/validate';
import { NEWS_FILTERS, toNewsPosts } from './companionContent';
import { toLandingPosts } from './content';
import { articleText, dateLabel, readTime } from './journalArticles';

describe('dateLabel', () => {
  it('renders an ISO date as the eyebrow format', () => {
    expect(dateLabel('2026-06-12')).toBe('12 Jun 2026');
    expect(dateLabel('2026-05-04')).toBe('04 May 2026');
  });

  it('does not shift the day across timezones', () => {
    // `new Date('2026-01-01')` is UTC midnight; formatting it anywhere west
    // of Greenwich yields 31 DEC 2025. The formatter must read the string.
    expect(dateLabel('2026-01-01')).toBe('01 Jan 2026');
    expect(dateLabel('2026-12-31')).toBe('31 Dec 2026');
  });
});

describe('readTime', () => {
  const words = (n: number) => Array.from({ length: n }, () => 'word').join(' ');

  it('derives minutes from the body at 200wpm', () => {
    expect(readTime([{ t: 'p', text: words(1200) }])).toBe('6 min');
    expect(readTime([{ t: 'p', text: words(600) }])).toBe('3 min');
  });

  it('counts headings and list items, not just paragraphs', () => {
    const body = [
      { t: 'p' as const, text: words(300) },
      { t: 'h2' as const, text: words(100) },
      { t: 'ul' as const, items: [words(100), words(100)] },
    ];
    expect(readTime(body)).toBe('3 min');
  });

  it('floors at one minute rather than reporting 0 min', () => {
    expect(readTime([{ t: 'p', text: 'Three short words.' }])).toBe('1 min');
  });
});

describe('articleText', () => {
  it('flattens every block into searchable prose', () => {
    const text = articleText([
      { t: 'h2', text: 'Incentives' },
      { t: 'p', text: 'The deal on offer' },
      { t: 'ul', items: ['guides instead of solving', 'grounded in your course'] },
    ]);
    expect(text).toContain('Incentives');
    expect(text).toContain('The deal on offer');
    expect(text).toContain('grounded in your course');
  });

  it('reads an image as its caption, never its alt text', () => {
    const text = articleText([
      { t: 'p', text: 'Before.' },
      { t: 'img', src: '/a.webp', alt: 'Alt words for a screen reader.', caption: 'February 2026.' },
      { t: 'img', src: '/b.webp', alt: 'No caption on this one.' },
      { t: 'p', text: 'After.' },
    ]);
    expect(text).toBe('Before. February 2026. After.');
  });
});

describe('the card surfaces agree with the article list', () => {
  it('/news cards carry the article tag, date, read time and searchable body', () => {
    const posts = toNewsPosts(JOURNAL_FIXTURES);
    expect(posts.map((p) => p.slug)).toEqual(JOURNAL_FIXTURES.map((a) => a.slug));
    posts.forEach((post, i) => {
      const article = JOURNAL_FIXTURES[i];
      expect(post.cat).toBe(article.cat);
      expect(post.tag).toBe(article.tag);
      expect(post.title).toBe(article.title);
      expect(post.excerpt).toBe(article.deck);
      expect(post.art).toEqual(article.art);
      expect(post.date).toBe(dateLabel(article.publishedAt));
      expect(post.time).toBe(readTime(article.body));
      expect(post.text).toBe(articleText(article.body));
    });
  });

  it('landing cards are the three most recent articles, same metadata', () => {
    const posts = toLandingPosts(JOURNAL_FIXTURES);
    expect(posts).toHaveLength(3);
    posts.forEach((post, i) => {
      const article = JOURNAL_FIXTURES[i];
      expect(post.slug).toBe(article.slug);
      expect(post.tag).toBe(article.tag);
      expect(post.date).toBe(dateLabel(article.publishedAt));
      expect(post.time).toBe(readTime(article.body));
      expect(post.excerpt).toBe(article.deck);
      // The landing's client bundle gets card fields only, never the body.
      expect(post).not.toHaveProperty('body');
    });
  });

  it('fewer than three articles give that many landing cards; none give none', () => {
    expect(toLandingPosts(JOURNAL_FIXTURES.slice(0, 2))).toHaveLength(2);
    expect(toLandingPosts([])).toEqual([]);
    expect(toNewsPosts([])).toEqual([]);
  });

  it('every category an article may carry is a /news filter', () => {
    const keys = NEWS_FILTERS.map((f) => f.key).filter((k) => k !== 'all');
    expect([...ARTICLE_CATEGORIES].sort()).toEqual([...keys].sort());
  });
});
