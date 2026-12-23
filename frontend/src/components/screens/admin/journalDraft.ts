/**
 * Admin → Journal: the editor's model, with no React in it.
 *
 * A draft is the article as form fields (every value a string the admin is
 * typing). `problems` says what the backend would refuse, in the admin's
 * words, before a save is sent; `toWrite` is the upsert body; `importDraft`
 * loads an article pasted as JSON (the wire shape of GET /api/journal).
 *
 * The limits mirror backend/models/journal.py. The backend stays the judge:
 * these only spare a round trip.
 */
import type { AdminJournalArticle, JournalArticleWrite } from '@/lib/api';
import { ARTICLE_CATEGORIES, SLUG_PATTERN } from '@/lib/journal/validate';
import type { ArtMotif, ArticleBlock, ArticleCategory } from '@/lib/landing/journalArticles';

export const LIMITS = {
  slug: 120, tag: 40, title: 200, deck: 600, text: 5000, item: 1000, items: 50, blocks: 200,
  src: 500, alt: 300, caption: 300, motif: 40,
} as const;

export type BlockKind = ArticleBlock['t'];

export const BLOCK_LABELS: Record<BlockKind, string> = {
  h2: 'Heading', p: 'Paragraph', ul: 'List', img: 'Image',
};

/** One body block as fields. `text` is the heading or paragraph, or a list's items one per line. */
export interface BlockDraft {
  /** Stable React key; never sent. */
  key: string;
  t: BlockKind;
  text: string;
  src: string;
  alt: string;
  caption: string;
}

export interface ArticleDraft {
  slug: string;
  title: string;
  tag: string;
  cat: ArticleCategory;
  /** yyyy-mm-dd */
  publishedAt: string;
  artKind: 'photo' | 'motif';
  artSrc: string;
  motif: string;
  /** '' = the site's default art style. */
  style: string;
  deck: string;
  blocks: BlockDraft[];
  published: boolean;
}

let blockSeq = 0;

export function newBlock(t: BlockKind, fields: Partial<Omit<BlockDraft, 'key' | 't'>> = {}): BlockDraft {
  blockSeq += 1;
  return { key: `b${blockSeq}`, t, text: '', src: '', alt: '', caption: '', ...fields };
}

/** Today as the local yyyy-mm-dd a date input shows. */
export function localDay(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function newDraft(today: string = localDay()): ArticleDraft {
  return {
    slug: '', title: '', tag: 'Product', cat: 'product', publishedAt: today,
    artKind: 'motif', artSrc: '', motif: 'graph', style: '', deck: '',
    blocks: [newBlock('p')], published: false,
  };
}

function blockDraftOf(block: ArticleBlock): BlockDraft {
  if (block.t === 'ul') return newBlock('ul', { text: block.items.join('\n') });
  if (block.t === 'img') return newBlock('img', { src: block.src, alt: block.alt, caption: block.caption ?? '' });
  return newBlock(block.t, { text: block.text });
}

export function draftOf(article: AdminJournalArticle): ArticleDraft {
  const art = article.art;
  return {
    slug: article.slug, title: article.title, tag: article.tag, cat: article.cat,
    publishedAt: article.publishedAt, deck: article.deck, published: article.published,
    artKind: art.kind,
    artSrc: art.kind === 'photo' ? art.src : '',
    motif: art.kind === 'motif' ? art.motif : 'graph',
    style: art.kind === 'motif' ? art.style ?? '' : '',
    blocks: article.body.map(blockDraftOf),
  };
}

/** A title as a URL segment: lowercase words joined by hyphens. */
export function slugify(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LIMITS.slug)
    .replace(/-+$/, '');
}

/** A list block's items: its non-empty lines. */
export function listItems(text: string): string[] {
  return text.split('\n').map((line) => line.trim()).filter(Boolean);
}

const isSitePath = (v: string) => v.startsWith('/') && !v.startsWith('//');

function isIsoDay(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** "Title is empty." / "Title is over 200 characters." for one required text field. */
function textProblem(label: string, value: string, max: number): string | null {
  const text = value.trim();
  if (!text) return `${label} is empty.`;
  return text.length > max ? `${label} is over ${max} characters.` : null;
}

function imageProblems(block: BlockDraft, where: string): (string | null)[] {
  const src = block.src.trim();
  const caption = block.caption.trim();
  return [
    !src || isSitePath(src)
      ? textProblem(`${where}: the image path`, src, LIMITS.src)
      : `${where}: the image path must be a site path that starts with "/".`,
    textProblem(`${where}: the alt text`, block.alt, LIMITS.alt),
    caption.length > LIMITS.caption ? `${where}: the caption is over ${LIMITS.caption} characters.` : null,
  ];
}

function listProblems(block: BlockDraft, where: string): (string | null)[] {
  const items = listItems(block.text);
  if (items.length === 0) return [`${where}: the list has no items.`];
  return [
    items.length > LIMITS.items ? `${where}: the list has more than ${LIMITS.items} items.` : null,
    items.some((item) => item.length > LIMITS.item) ? `${where}: a list item is over ${LIMITS.item} characters.` : null,
  ];
}

function blockProblems(block: BlockDraft, index: number): (string | null)[] {
  const where = `Block ${index + 1} (${BLOCK_LABELS[block.t].toLowerCase()})`;
  if (block.t === 'img') return imageProblems(block, where);
  if (block.t === 'ul') return listProblems(block, where);
  return [textProblem(`${where}: the text`, block.text, LIMITS.text)];
}

function artProblem(draft: ArticleDraft): string | null {
  if (draft.artKind === 'motif') return textProblem('The cover drawing', draft.motif, LIMITS.motif);
  const src = draft.artSrc.trim();
  if (src && !isSitePath(src)) return 'The cover image must be a site path that starts with "/".';
  return textProblem('The cover image path', src, LIMITS.src);
}

function slugProblem(slug: string): string | null {
  if (!slug) return 'The link is empty.';
  if (slug.length > LIMITS.slug) return `The link is over ${LIMITS.slug} characters.`;
  return SLUG_PATTERN.test(slug) ? null : 'The link is lowercase words joined by hyphens (ten-months-in).';
}

/** Everything a save would be refused for, as sentences. Empty = ready to save. */
export function problems(draft: ArticleDraft): string[] {
  const found: (string | null)[] = [
    textProblem('The title', draft.title, LIMITS.title),
    slugProblem(draft.slug.trim()),
    textProblem('The tag', draft.tag, LIMITS.tag),
    isIsoDay(draft.publishedAt) ? null : 'The date is not a real day.',
    artProblem(draft),
    textProblem('The summary', draft.deck, LIMITS.deck),
    draft.blocks.length > LIMITS.blocks ? `The body has more than ${LIMITS.blocks} blocks.` : null,
    ...draft.blocks.flatMap(blockProblems),
  ];
  return found.filter((p): p is string => p !== null);
}

function blockOf(block: BlockDraft): ArticleBlock {
  if (block.t === 'ul') return { t: 'ul', items: listItems(block.text) };
  if (block.t === 'img') {
    const caption = block.caption.trim();
    const image = { t: 'img' as const, src: block.src.trim(), alt: block.alt.trim() };
    return caption ? { ...image, caption } : image;
  }
  return { t: block.t, text: block.text.trim() };
}

/** The upsert body for a draft with no `problems`. */
export function toWrite(draft: ArticleDraft): JournalArticleWrite {
  const style = draft.style.trim();
  const motif = draft.motif.trim() as ArtMotif;
  return {
    tag: draft.tag.trim(),
    cat: draft.cat,
    publishedAt: draft.publishedAt,
    art: draft.artKind === 'photo'
      ? { kind: 'photo', src: draft.artSrc.trim() }
      : style ? { kind: 'motif', motif, style } : { kind: 'motif', motif },
    title: draft.title.trim(),
    deck: draft.deck.trim(),
    body: draft.blocks.map(blockOf),
    published: draft.published,
  };
}

// --- JSON import -----------------------------------------------------------

type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function importedBlock(raw: unknown, index: number): BlockDraft | string {
  if (!isRecord(raw)) return `Block ${index + 1} is not an object.`;
  if (raw.t === 'h2' || raw.t === 'p') return newBlock(raw.t, { text: str(raw.text) });
  if (raw.t === 'ul') {
    const items = Array.isArray(raw.items) ? raw.items.map(str) : [];
    return newBlock('ul', { text: items.join('\n') });
  }
  if (raw.t === 'img') return newBlock('img', { src: str(raw.src), alt: str(raw.alt), caption: str(raw.caption) });
  return `Block ${index + 1} has a type this editor does not know (${JSON.stringify(raw.t)}).`;
}

function importedArt(raw: unknown): Pick<ArticleDraft, 'artKind' | 'artSrc' | 'motif' | 'style'> {
  if (isRecord(raw) && raw.kind === 'photo') return { artKind: 'photo', artSrc: str(raw.src), motif: 'graph', style: '' };
  const art = isRecord(raw) ? raw : {};
  return { artKind: 'motif', artSrc: '', motif: str(art.motif) || 'graph', style: str(art.style) };
}

export type ImportResult = { ok: true; draft: ArticleDraft } | { ok: false; error: string };

/**
 * A draft from pasted JSON: one article in the wire shape, bare or wrapped as
 * `{"article": {...}}`. Lenient about what is missing (the form's `problems`
 * then says what to fix) and strict only about what it cannot hold: text that
 * is not JSON, and a body block of a type the editor has no fields for.
 * A missing slug is made from the title; `published` defaults to a draft.
 */
export function importDraft(text: string): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That is not valid JSON.' };
  }
  const raw = isRecord(parsed) && isRecord(parsed.article) ? parsed.article : parsed;
  if (!isRecord(raw)) return { ok: false, error: 'Paste one article as a JSON object.' };
  if (raw.body !== undefined && !Array.isArray(raw.body)) return { ok: false, error: 'The body must be a list of blocks.' };

  const blocks: BlockDraft[] = [];
  for (const [index, block] of ((raw.body as unknown[] | undefined) ?? []).entries()) {
    const made = importedBlock(block, index);
    if (typeof made === 'string') return { ok: false, error: made };
    blocks.push(made);
  }
  const title = str(raw.title);
  const cat = ARTICLE_CATEGORIES.find((c) => c === raw.cat) ?? 'product';
  return {
    ok: true,
    draft: {
      slug: str(raw.slug) || slugify(title),
      title,
      tag: str(raw.tag),
      cat,
      publishedAt: str(raw.publishedAt) || localDay(),
      ...importedArt(raw.art),
      deck: str(raw.deck),
      blocks,
      published: raw.published === true,
    },
  };
}
