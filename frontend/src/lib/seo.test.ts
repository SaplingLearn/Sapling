/**
 * The metadata and structured-data helpers in lib/seo.ts. What each route
 * serves is asserted against the route tree in app/seo.test.ts; this file pins
 * the helpers themselves.
 */
import { describe, it, expect } from 'vitest';
import {
  OG_IMAGE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  articleJsonLd,
  organizationJsonLd,
  pageMetadata,
  serializeJsonLd,
  softwareApplicationJsonLd,
  websiteJsonLd,
} from './seo';

const SITE = 'https://saplinglearn.com';

describe('site title', () => {
  it('says what Sapling is, not only its name, within a search result line', () => {
    expect(SITE_TITLE.startsWith(`${SITE_NAME}:`)).toBe(true);
    expect(SITE_TITLE.toLowerCase()).toContain('study');
    expect(SITE_TITLE.length).toBeLessThanOrEqual(60);
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(160);
  });
});

describe('pageMetadata', () => {
  const meta = pageMetadata({ title: 'FAQ', description: 'Questions.', path: '/faq' });

  it('keeps the bare title for the root template and canonicalises to the path', () => {
    expect(meta.title).toBe('FAQ');
    expect(meta.description).toBe('Questions.');
    expect(meta.alternates?.canonical).toBe('/faq');
  });

  it("describes this page in its cards, not the home page's", () => {
    expect(meta.openGraph).toMatchObject({
      type: 'website',
      siteName: SITE_NAME,
      title: 'FAQ · Sapling',
      description: 'Questions.',
      url: '/faq',
      images: [OG_IMAGE],
    });
    expect(meta.twitter).toMatchObject({
      card: 'summary_large_image',
      title: 'FAQ · Sapling',
      description: 'Questions.',
      images: [OG_IMAGE.url],
    });
  });

  it('marks an article and carries its publish date', () => {
    const article = pageMetadata({
      title: 'A post',
      description: 'Deck.',
      path: '/news/a-post',
      type: 'article',
      publishedTime: '2026-11-02',
    });
    expect(article.openGraph).toMatchObject({ type: 'article', publishedTime: '2026-11-02', url: '/news/a-post' });
  });
});

describe('JSON-LD', () => {
  it('names the organization with what it does and where else it lives', () => {
    const org = organizationJsonLd(SITE);
    expect(org).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      '@id': `${SITE}/#organization`,
      name: 'Sapling',
      url: `${SITE}/`,
      logo: `${SITE}/sapling-word-icon.png`,
    });
    expect(org.sameAs).toContain('https://github.com/SaplingLearn');
  });

  it('ties the website and the app to that organization', () => {
    expect(websiteJsonLd(SITE)).toMatchObject({
      '@type': 'WebSite',
      url: `${SITE}/`,
      publisher: { '@id': `${SITE}/#organization` },
    });
    const app = softwareApplicationJsonLd(SITE);
    expect(app).toMatchObject({
      '@type': 'SoftwareApplication',
      applicationCategory: 'EducationalApplication',
      publisher: { '@id': `${SITE}/#organization` },
    });
    // No price or rating is claimed until there is one to state.
    expect(app).not.toHaveProperty('offers');
    expect(app).not.toHaveProperty('aggregateRating');
  });

  it('describes an article by its own URL, title and date', () => {
    const doc = articleJsonLd(SITE, { slug: 'a-post', title: 'A post', deck: 'Deck.', publishedAt: '2026-11-02' });
    expect(doc).toMatchObject({
      '@type': 'Article',
      headline: 'A post',
      description: 'Deck.',
      datePublished: '2026-11-02',
      url: `${SITE}/news/a-post`,
      mainEntityOfPage: `${SITE}/news/a-post`,
    });
  });

  it('cannot close its own script element, and still parses to the same data', () => {
    const data = { headline: 'x</script><script>alert(1)</script>' };
    const text = serializeJsonLd(data);
    expect(text).not.toContain('<');
    expect(JSON.parse(text)).toEqual(data);
  });
});
