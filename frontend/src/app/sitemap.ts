import type { MetadataRoute } from 'next';
import { resolveSiteUrl } from '@/lib/deployGuard';
import { JOBS } from './(public)/careers/jobs';
import { JOURNAL_ARTICLES } from '@/lib/landing/journalArticles';

// Only the public marketing/legal surface belongs here — the app shell is
// auth-gated and disallowed in robots.ts.
//
// Every static route under (public) is listed, and the two dynamic segments
// are generated from the data that feeds their `generateStaticParams`, so a
// new job or article is in the sitemap the moment it is published. seo.test.ts
// checks this list against the route tree rather than a second hand-kept copy
// (#616).
export default function sitemap(): MetadataRoute.Sitemap {
  const base = resolveSiteUrl(process.env);
  return [
    { url: `${base}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/about`, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${base}/careers`, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${base}/faq`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${base}/gallery`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${base}/news`, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${base}/wiki`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${base}/privacy`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${base}/terms`, changeFrequency: 'yearly', priority: 0.3 },
    ...JOBS.map(job => ({
      url: `${base}/careers/${job.slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    })),
    ...JOURNAL_ARTICLES.map(article => ({
      url: `${base}/news/${article.slug}`,
      changeFrequency: 'monthly' as const,
      priority: 0.4,
    })),
  ];
}
