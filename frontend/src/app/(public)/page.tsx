import { getJournalArticles } from '@/lib/journal/server';
import { toLandingPosts } from '@/lib/landing/content';
import { LandingPage } from './LandingPage';
import { JsonLd } from '@/components/JsonLd';
import { resolveSiteUrl } from '@/lib/deployGuard';
import { softwareApplicationJsonLd } from '@/lib/seo';

/**
 * `/`: the landing. Everything on it is client-side (LandingPage.tsx) except
 * the journal's stories, read here on the server so the latest three are the
 * database's, not a list baked into the bundle. With no articles (or no API)
 * the journal section is left out and the rest of the page is unchanged.
 *
 * Freshness is lib/journal/server.ts's comment: 300 s wherever Next has a
 * cache (R2 on Cloudflare), every request on a Worker preview (it has none).
 */
export const revalidate = 300;

export default async function Page() {
  const articles = await getJournalArticles();
  return (
    <>
      <JsonLd data={softwareApplicationJsonLd(resolveSiteUrl(process.env))} />
      <LandingPage posts={toLandingPosts(articles)} />
    </>
  );
}
