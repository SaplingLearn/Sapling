/**
 * The Sapling Journal: what a post is, and the helpers every surface formats
 * it with.
 *
 * Posts live in the database and are read from GET /api/journal by
 * `lib/journal/server.ts` (validated by `lib/journal/validate.ts`); the wire
 * shape is `JournalArticle` below, mirrored by backend/models/journal.py. The
 * landing cards (`toLandingPosts` in content.ts), the /news index
 * (`toNewsPosts` in companionContent.ts) and the article pages at
 * /news/[slug] all derive from that one list. Before #601 those three
 * surfaces each carried their own hand-typed tag, date and read time, and
 * had already drifted apart.
 *
 * Two consequences worth knowing:
 *   - `publishedAt` is an ISO day and `dateLabel` is the one formatter. Never
 *     print a date any other way.
 *   - `time` is not a field. Read time is derived from the body by
 *     `readTime`, so it cannot disagree with the article it describes.
 *
 * Bodies are typed blocks rather than JSX so the article page owns all
 * presentation and the content stays plain text, which is also what lets
 * /news search the prose, not just the excerpt.
 */

export type ArticleBlock =
  | { t: 'h2'; text: string }
  | { t: 'p'; text: string }
  | { t: 'ul'; items: string[] }
  /** An image in the body: a site path, what it shows, and an optional line under it. */
  | { t: 'img'; src: string; alt: string; caption?: string };

/** Motif illustrations live in components/journal/ArticleArt.tsx. */
export type ArtMotif = 'graph' | 'spacing' | 'teachback' | 'syllabus' | 'canopy' | 'loop' | 'guide' | 'vault' | 'approach' | 'context' | 'waitlist';

/**
 * Every post has artwork. A post with no photograph gets a drawn motif
 * rather than the empty tinted panel /news used to render (#601).
 */
export type ArticleArt =
  | { kind: 'photo'; src: string }
  /** `style` names an art style (components/journal/styles.ts); unset or unknown = the site default. */
  | { kind: 'motif'; motif: ArtMotif; style?: string };

/** Filter bucket on /news. Must be a `NEWS_FILTERS` key. */
export type ArticleCategory = 'founding' | 'perspective' | 'product' | 'release';

export interface JournalArticle {
  slug: string;
  /** Display label on the card and article header. */
  tag: string;
  cat: ArticleCategory;
  /** ISO `YYYY-MM-DD`. Every rendered date derives from this. */
  publishedAt: string;
  art: ArticleArt;
  title: string;
  /** One-line standfirst under the title — the card excerpt, verbatim. */
  deck: string;
  body: ArticleBlock[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The one date format: `12 Jun 2026`.
 *
 * Reads the ISO string directly instead of going through `Date`, which parses
 * a bare `YYYY-MM-DD` as UTC midnight and would print the previous day for
 * anyone west of Greenwich.
 */
export function dateLabel(publishedAt: string): string {
  const [year, month, day] = publishedAt.split('-');
  return `${day} ${MONTHS[Number(month) - 1]} ${year}`;
}

/** What a block says in words. An image says its caption; its alt text is not prose. */
function blockText(block: ArticleBlock): string {
  if (block.t === 'ul') return block.items.join(' ');
  if (block.t === 'img') return block.caption ?? '';
  return block.text;
}

/** Every block flattened to prose — read-time input, and what /news searches. */
export function articleText(body: ArticleBlock[]): string {
  return body.map(blockText).filter(Boolean).join(' ');
}

const WORDS_PER_MINUTE = 200;

/** Read time derived from the article itself, floored at a minute. */
export function readTime(body: ArticleBlock[]): string {
  const words = articleText(body).split(/\s+/).filter(Boolean).length;
  return `${Math.max(1, Math.round(words / WORDS_PER_MINUTE))} min`;
}
