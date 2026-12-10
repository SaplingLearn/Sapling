/**
 * Journal articles for tests, in the wire shape GET /api/journal serves.
 * Newest first, like the API. Short bodies; the read-time tests build their
 * own word counts.
 */
import type { JournalArticle } from '@/lib/landing/journalArticles';

export const JOURNAL_FIXTURES: JournalArticle[] = [
  {
    slug: 'the-map-we-keep-for-ourselves',
    tag: 'Perspective',
    cat: 'perspective',
    publishedAt: '2026-09-03',
    art: { kind: 'motif', motif: 'canopy' },
    title: 'The map we keep for ourselves',
    deck: 'The four people building Sapling had the same problem it solves.',
    body: [
      { t: 'p', text: 'Sapling exists because things fall out of your head between weeks.' },
      { t: 'h2', text: 'So we built ourselves one' },
      { t: 'ul', items: ['Orient before you start', 'Record when you learn something'] },
    ],
  },
  {
    slug: 'why-we-built-sapling',
    tag: 'Founding',
    cat: 'founding',
    publishedAt: '2026-06-12',
    art: { kind: 'photo', src: '/journal-founding.png' },
    title: 'Why we built Sapling',
    deck: 'Four students, one recurring frustration.',
    body: [{ t: 'p', text: 'We kept losing what we learned between exams.' }],
  },
  {
    slug: 'how-the-knowledge-graph-works',
    tag: 'Product',
    cat: 'product',
    publishedAt: '2026-04-18',
    art: { kind: 'motif', motif: 'graph' },
    title: 'How the knowledge graph works',
    deck: 'Every concept in your course, and what you have shown you know.',
    body: [{ t: 'p', text: 'Mastery moves only on graded evidence.' }],
  },
  {
    slug: 'teachback-is-live',
    tag: 'Release',
    cat: 'release',
    publishedAt: '2026-03-22',
    art: { kind: 'motif', motif: 'teachback' },
    title: 'Teachback is live',
    deck: 'Explain it back, and the tutor checks your reasoning.',
    body: [{ t: 'p', text: 'Teaching is the fastest way to find a gap.' }],
  },
];
