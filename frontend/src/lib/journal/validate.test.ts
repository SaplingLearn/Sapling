/** What the journal accepts off the wire: valid articles pass, the rest drop. */
import { describe, expect, it } from 'vitest';
import { JOURNAL_FIXTURES } from '@/test-utils/journalFixtures';
import { parseArticle, parseArticleList } from './validate';

const good = JOURNAL_FIXTURES[0];
const withField = (patch: Record<string, unknown>) => ({ ...good, ...patch });

describe('parseArticle', () => {
  it('accepts every fixture unchanged', () => {
    for (const article of JOURNAL_FIXTURES) expect(parseArticle(article), article.slug).toEqual(article);
  });

  it('drops keys the shape does not have', () => {
    expect(parseArticle(withField({ published: true, id: 7 }))).toEqual(good);
  });

  it('accepts a motif it has never heard of (ArticleArt draws a fallback)', () => {
    expect(parseArticle(withField({ art: { kind: 'motif', motif: 'brand-new' } }))?.art).toEqual({
      kind: 'motif',
      motif: 'brand-new',
    });
  });

  it('keeps a motif\'s style name, even one this build does not know', () => {
    for (const style of ['ink', 'not-a-style']) {
      expect(parseArticle(withField({ art: { kind: 'motif', motif: 'loop', style } }))?.art).toEqual({
        kind: 'motif',
        motif: 'loop',
        style,
      });
    }
  });

  it.each([
    ['a number', 3],
    ['an empty string', ''],
    ['null', null],
    ['an object', { name: 'ink' }],
  ])('drops a style that is %s, keeping the motif', (_, style) => {
    expect(parseArticle(withField({ art: { kind: 'motif', motif: 'loop', style } }))?.art).toEqual({
      kind: 'motif',
      motif: 'loop',
    });
  });

  it('accepts a site-path photo', () => {
    const src = '/journal-founding.png';
    expect(parseArticle(withField({ art: { kind: 'photo', src } }))?.art).toEqual({ kind: 'photo', src });
  });

  it('accepts a body image, with or without a caption', () => {
    const shot = { t: 'img', src: '/journal/dashboard-2026-02.webp', alt: 'The first dashboard.' };
    const captioned = { ...shot, caption: 'February 2026.' };
    expect(parseArticle(withField({ body: [shot, captioned] }))?.body).toEqual([shot, captioned]);
  });

  it.each([
    ['a number', 3],
    ['an empty string', ''],
    ['null', null],
  ])('drops an image caption that is %s, keeping the image', (_, caption) => {
    const shot = { t: 'img', src: '/a.webp', alt: 'A screenshot.' };
    expect(parseArticle(withField({ body: [{ ...shot, caption }] }))?.body).toEqual([shot]);
  });

  it.each([
    ['not an object', null],
    ['an array', [good]],
    ['a missing slug', withField({ slug: undefined })],
    ['a slug that is not kebab case', withField({ slug: 'Not A Slug' })],
    ['a slug with a path in it', withField({ slug: '../admin' })],
    ['an empty title', withField({ title: '  ' })],
    ['a missing deck', withField({ deck: undefined })],
    ['a numeric tag', withField({ tag: 3 })],
    ['an unknown category', withField({ cat: 'gossip' })],
    ['a non-ISO date', withField({ publishedAt: '9/3/2026' })],
    ['an impossible date', withField({ publishedAt: '2026-13-40' })],
    ['a photo with an http src', withField({ art: { kind: 'photo', src: 'http://x.test/a.png' } })],
    ['a photo with an external https src', withField({ art: { kind: 'photo', src: 'https://x.test/a.png' } })],
    ['a protocol-relative photo', withField({ art: { kind: 'photo', src: '//x.test/a.png' } })],
    ['an empty motif', withField({ art: { kind: 'motif', motif: '' } })],
    ['an unknown art kind', withField({ art: { kind: 'video', src: '/a.mp4' } })],
    ['a body that is not a list', withField({ body: 'text' })],
    ['an unknown block', withField({ body: [{ t: 'h1', text: 'x' }] })],
    ['an empty paragraph', withField({ body: [{ t: 'p', text: '' }] })],
    ['a list with no items', withField({ body: [{ t: 'ul', items: [] }] })],
    ['a list with a non-text item', withField({ body: [{ t: 'ul', items: ['a', 2] }] })],
    ['an image with no alt text', withField({ body: [{ t: 'img', src: '/a.webp' }] })],
    ['an image with an empty alt text', withField({ body: [{ t: 'img', src: '/a.webp', alt: ' ' }] })],
    ['an image with no src', withField({ body: [{ t: 'img', alt: 'x' }] })],
    ['an image with an external src', withField({ body: [{ t: 'img', src: 'https://x.test/a.png', alt: 'x' }] })],
    ['a protocol-relative image', withField({ body: [{ t: 'img', src: '//x.test/a.png', alt: 'x' }] })],
  ])('rejects %s', (_label, raw) => {
    expect(parseArticle(raw)).toBeNull();
  });
});

describe('parseArticleList', () => {
  it('keeps the valid articles, newest first, and drops the malformed ones', () => {
    const [a, b, c] = JOURNAL_FIXTURES;
    const list = parseArticleList({ articles: [c, { ...b, cat: 'nope' }, a, 'junk'] });
    expect(list?.map((x) => x.slug)).toEqual([a.slug, c.slug]);
  });

  it('keeps the first of two articles with one slug', () => {
    const dup = { ...JOURNAL_FIXTURES[0], title: 'Second copy' };
    expect(parseArticleList({ articles: [JOURNAL_FIXTURES[0], dup] })?.map((x) => x.title)).toEqual([
      JOURNAL_FIXTURES[0].title,
    ]);
  });

  it('an empty list is a valid answer', () => {
    expect(parseArticleList({ articles: [] })).toEqual([]);
  });

  it.each([null, [], { articles: null }, { items: [] }])('a body of %j is not a list response', (raw) => {
    expect(parseArticleList(raw)).toBeNull();
  });
});
