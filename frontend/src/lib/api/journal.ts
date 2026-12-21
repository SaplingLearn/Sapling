import type { JournalArticle } from '@/lib/landing/journalArticles';

import { fetchJSON } from './client';

// The Sapling Journal, admin side: backend routes/admin_journal.py over
// services/journal/admin.py. The public reads are server-side
// (lib/journal/server.ts); these are the admin console's calls. The writes
// need the admin step-up, since they change the public site.

/** An article as the admin list shows it: drafts included. */
export interface AdminJournalArticle extends JournalArticle {
  published: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** The upsert body: the article without its slug (the slug is the path). */
export type JournalArticleWrite = Omit<JournalArticle, 'slug'> & { published: boolean };

const articleUrl = (slug: string) => `/api/admin/journal/${encodeURIComponent(slug)}`;

/** Every article, newest first. */
export const adminJournalArticles = () =>
  fetchJSON<{ articles: AdminJournalArticle[] }>('/api/admin/journal');

/** Create the article at `slug`, or replace it whole. */
export const adminSaveJournalArticle = (slug: string, body: JournalArticleWrite) =>
  fetchJSON<{ article: AdminJournalArticle }>(articleUrl(slug), { method: 'PUT', body: JSON.stringify(body) });

export const adminDeleteJournalArticle = (slug: string) =>
  fetchJSON<{ deleted: string }>(articleUrl(slug), { method: 'DELETE' });
