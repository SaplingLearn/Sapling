/**
 * Runtime check for a Sapling Journal article off the wire.
 *
 * GET /api/journal serves the `JournalArticle` shape from
 * `lib/landing/journalArticles.ts` (backend/models/journal.py mirrors it),
 * but a type is no promise about JSON. Every surface that renders an article
 * goes through `parseArticle`, so a malformed row is dropped here instead of
 * throwing in a page: one bad article must not take /news, the landing or the
 * sitemap down with it.
 *
 * The result is rebuilt field by field, so an unknown key on the wire never
 * reaches a page or a client component's props.
 */
import type {
  ArtMotif,
  ArticleArt,
  ArticleBlock,
  ArticleCategory,
  JournalArticle,
} from '@/lib/landing/journalArticles';

/** The URL segment of /news/[slug]; the backend's SLUG_PATTERN. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The /news filter buckets an article may be filed under. */
export const ARTICLE_CATEGORIES: readonly ArticleCategory[] = ['founding', 'perspective', 'product', 'release'];

type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

/** `YYYY-MM-DD` naming a real day (`dateLabel` indexes the month). */
function isIsoDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * A site path (`/journal-founding.png`), as the backend allows. No external
 * URLs: photo art and body images render with next/image and next.config.ts
 * has no `images.remotePatterns`.
 */
function isPhotoSrc(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith('/') && !v.startsWith('//');
}

function parseArt(raw: unknown): ArticleArt | null {
  if (!isRecord(raw)) return null;
  if (raw.kind === 'photo' && isPhotoSrc(raw.src)) return { kind: 'photo', src: raw.src };
  // Any motif name is accepted: ArticleArt draws a fallback for one it does
  // not know, so a motif added on the backend first still renders.
  // A style name is kept as written: ArticleArt draws the default style for
  // one it does not know. Anything but a non-empty string is dropped.
  if (raw.kind === 'motif' && isText(raw.motif)) {
    const motif = raw.motif as ArtMotif;
    return isText(raw.style) ? { kind: 'motif', motif, style: raw.style } : { kind: 'motif', motif };
  }
  return null;
}

function parseBlock(raw: unknown): ArticleBlock | null {
  if (!isRecord(raw)) return null;
  if ((raw.t === 'h2' || raw.t === 'p') && isText(raw.text)) return { t: raw.t, text: raw.text };
  if (raw.t === 'ul' && Array.isArray(raw.items) && raw.items.length > 0 && raw.items.every(isText)) {
    return { t: 'ul', items: [...raw.items] };
  }
  if (raw.t === 'img' && isPhotoSrc(raw.src) && isText(raw.alt)) {
    // A caption is optional; anything but a non-empty string is dropped.
    return isText(raw.caption)
      ? { t: 'img', src: raw.src, alt: raw.alt, caption: raw.caption }
      : { t: 'img', src: raw.src, alt: raw.alt };
  }
  return null;
}

function parseBody(raw: unknown): ArticleBlock[] | null {
  if (!Array.isArray(raw)) return null;
  const blocks = raw.map(parseBlock);
  return blocks.every((b): b is ArticleBlock => b !== null) ? blocks : null;
}

const isCategory = (v: unknown): v is ArticleCategory =>
  typeof v === 'string' && (ARTICLE_CATEGORIES as readonly string[]).includes(v);

/** The article, or null when any field is missing or malformed. */
export function parseArticle(raw: unknown): JournalArticle | null {
  if (!isRecord(raw)) return null;
  const { slug, tag, cat, publishedAt, title, deck } = raw;
  if (typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) return null;
  if (!isText(tag) || !isText(title) || !isText(deck)) return null;
  if (!isCategory(cat) || !isIsoDay(publishedAt)) return null;
  const art = parseArt(raw.art);
  const body = parseBody(raw.body);
  if (!art || !body) return null;
  return { slug, tag, cat, publishedAt, art, title, deck, body };
}

/**
 * The valid articles of a list response, newest first, one per slug.
 *
 * The backend already orders them; sorting again (stably, so its tie order
 * stands) keeps "the latest three" on the landing true whatever it sends.
 */
export function parseArticleList(raw: unknown): JournalArticle[] | null {
  if (!isRecord(raw) || !Array.isArray(raw.articles)) return null;
  const seen = new Set<string>();
  const articles: JournalArticle[] = [];
  for (const item of raw.articles) {
    const article = parseArticle(item);
    if (!article || seen.has(article.slug)) continue;
    seen.add(article.slug);
    articles.push(article);
  }
  return articles.sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : a.publishedAt > b.publishedAt ? -1 : 0));
}
