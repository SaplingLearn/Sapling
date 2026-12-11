import { getJournalArticles } from '@/lib/journal/server';
import { toNewsPosts } from '@/lib/landing/companionContent';
import { NewsIndex } from './NewsIndex';

/**
 * /news: the Journal's articles, read on the server and handed to the
 * client index (search and the category menu) as cards. Metadata lives on
 * the segment layout.
 *
 * Freshness is lib/journal/server.ts's comment: 300 s where Next has a
 * cache, every request on the Cloudflare deploy (it has none).
 */
export const revalidate = 300;

export default async function NewsPage() {
  const articles = await getJournalArticles();
  return <NewsIndex posts={toNewsPosts(articles)} />;
}
