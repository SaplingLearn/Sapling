/**
 * The site's search and link-preview metadata, in one place.
 *
 * Two things live here because every public route needs both:
 *
 * - `pageMetadata`: a route's title, description, canonical AND its Open Graph
 *   and Twitter cards. Next merges metadata shallowly, so a route that exports
 *   only `title` inherits the ROOT's `openGraph` whole: its link preview then
 *   shows the home page's title and `og:url` of `/`, whatever page was shared.
 *   A route that states its own `openGraph` replaces the root's whole object,
 *   so the site name and image are restated here every time.
 *
 * - the JSON-LD documents (Organization, WebSite, SoftwareApplication,
 *   Article) the public pages render through `components/JsonLd.tsx`.
 *
 * Naming: "Sapling" alone is shared with other companies (Macmillan's Sapling
 * Learning homework platform among them), so the default title and the
 * structured data always pair the name with what it is.
 */
import type { Metadata } from 'next';

export const SITE_NAME = 'Sapling';

/** The home page's title, and the fallback for any route without its own. */
export const SITE_TITLE = 'Sapling: AI study companion for college courses';

export const SITE_DESCRIPTION =
  'Upload your syllabus, slides and notes and Sapling maps what you know in each ' +
  'course, with a tutor and quizzes that help you learn the rest yourself.';

/** Child titles render as `About · Sapling` (the root layout's template). */
export const TITLE_SUFFIX = ` · ${SITE_NAME}`;

/** public/og.png. Relative: `metadataBase` resolves it against the deploy host. */
export const OG_IMAGE = { url: '/og.png', width: 1200, height: 630, alt: SITE_TITLE } as const;

const SCHEMA_CONTEXT = 'https://schema.org';
const ORGANIZATION_SAME_AS = ['https://github.com/SaplingLearn'];
const LOGO_PATH = '/sapling-word-icon.png';

export interface PageMetadataInput {
  /** The page's own title, without the site suffix. */
  title: string;
  description: string;
  /** The route's path from the site root, e.g. `/faq`. Its canonical. */
  path: string;
  /** `article` adds the published date to the Open Graph card. */
  type?: 'website' | 'article';
  /** ISO date, for `type: 'article'`. */
  publishedTime?: string;
}

/**
 * Metadata for one public route: its own title, description and canonical,
 * with Open Graph and Twitter cards that describe THIS page.
 */
export function pageMetadata({ title, description, path, type = 'website', publishedTime }: PageMetadataInput): Metadata {
  const cardTitle = `${title}${TITLE_SUFFIX}`;
  const shared = { siteName: SITE_NAME, title: cardTitle, description, url: path, images: [OG_IMAGE] };
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph:
      type === 'article'
        ? { ...shared, type: 'article', ...(publishedTime ? { publishedTime } : {}) }
        : { ...shared, type: 'website' },
    twitter: { card: 'summary_large_image', title: cardTitle, description, images: [OG_IMAGE.url] },
  };
}

export type JsonLdDocument = Record<string, unknown>;

const organizationRef = (siteUrl: string) => ({ '@id': `${siteUrl}/#organization` });

/** Who publishes the site. Rendered once, on every public page. */
export function organizationJsonLd(siteUrl: string): JsonLdDocument {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'Organization',
    ...organizationRef(siteUrl),
    name: SITE_NAME,
    alternateName: 'Sapling Learn',
    url: `${siteUrl}/`,
    logo: `${siteUrl}${LOGO_PATH}`,
    description: 'Sapling is an AI study companion for college courses, built by students.',
    sameAs: ORGANIZATION_SAME_AS,
  };
}

/** The site itself, tied to its publisher. Rendered once, on every public page. */
export function websiteJsonLd(siteUrl: string): JsonLdDocument {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'WebSite',
    '@id': `${siteUrl}/#website`,
    name: SITE_NAME,
    alternateName: SITE_TITLE,
    url: `${siteUrl}/`,
    description: SITE_DESCRIPTION,
    publisher: organizationRef(siteUrl),
    inLanguage: 'en',
  };
}

/** The product, for the home page. No price or rating: none is stated yet. */
export function softwareApplicationJsonLd(siteUrl: string): JsonLdDocument {
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'SoftwareApplication',
    '@id': `${siteUrl}/#app`,
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: `${siteUrl}/`,
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'Web',
    audience: { '@type': 'EducationalAudience', educationalRole: 'student' },
    publisher: organizationRef(siteUrl),
  };
}

export interface ArticleJsonLdInput {
  slug: string;
  title: string;
  deck: string;
  /** ISO `YYYY-MM-DD`. */
  publishedAt: string;
}

/** One Journal article. The author is the team: posts carry no personal byline. */
export function articleJsonLd(siteUrl: string, article: ArticleJsonLdInput): JsonLdDocument {
  const url = `${siteUrl}/news/${article.slug}`;
  return {
    '@context': SCHEMA_CONTEXT,
    '@type': 'Article',
    headline: article.title,
    description: article.deck,
    datePublished: article.publishedAt,
    dateModified: article.publishedAt,
    url,
    mainEntityOfPage: url,
    image: `${siteUrl}${OG_IMAGE.url}`,
    author: { '@type': 'Organization', name: 'The Sapling team', url: `${siteUrl}/about` },
    publisher: organizationRef(siteUrl),
    inLanguage: 'en',
  };
}

/**
 * A JSON-LD document as the text of a `<script type="application/ld+json">`.
 * `<` is escaped so a title containing `</script>` cannot close the element
 * (Next's own JSON-LD guidance); the JSON still parses to the same values.
 */
export function serializeJsonLd(data: JsonLdDocument): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
