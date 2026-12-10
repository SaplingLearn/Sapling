// @vitest-environment jsdom
/**
 * /news: the server page reads the journal (lib/journal/server.ts, mocked
 * here) and hands the client index its cards; the category menu inside the
 * search field narrows them; with no articles at all the page says so.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { JOURNAL_FIXTURES } from '@/test-utils/journalFixtures';
import type { JournalArticle } from '@/lib/landing/journalArticles';

const getJournalArticles = vi.fn<() => Promise<JournalArticle[]>>();
vi.mock('@/lib/journal/server', () => ({ getJournalArticles: () => getJournalArticles() }));

import NewsPage from './page';

const cards = () => document.querySelectorAll('a[href^="/news/"]');

/** The async server component, resolved and rendered. */
async function renderPage() {
  render(await NewsPage());
}

beforeEach(() => getJournalArticles.mockResolvedValue(JOURNAL_FIXTURES));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('NewsPage', () => {
  it('renders one card per article the API returned, linking to its page', async () => {
    await renderPage();
    expect(getJournalArticles).toHaveBeenCalledTimes(1);
    expect([...cards()].map((a) => a.getAttribute('href'))).toEqual(
      JOURNAL_FIXTURES.map((a) => `/news/${a.slug}`),
    );
    expect(screen.queryByTestId('news-none')).toBeNull();
  });

  it('with no articles shows the "no stories yet" panel and no search field', async () => {
    getJournalArticles.mockResolvedValue([]);
    await renderPage();
    expect(screen.getByTestId('news-none')).toHaveTextContent('No stories yet');
    expect(screen.queryByTestId('news-search')).toBeNull();
    expect(cards()).toHaveLength(0);
  });
});

describe('NewsPage category menu', () => {
  it('sits in the search landmark and narrows the cards to one category', async () => {
    const user = userEvent.setup();
    await renderPage();
    const trigger = screen.getByTestId('news-category');
    expect(screen.getByRole('search')).toContainElement(trigger);
    expect(trigger).toHaveAccessibleName('Category: All');
    expect(cards()).toHaveLength(JOURNAL_FIXTURES.length);

    await user.click(trigger);
    await user.click(screen.getByTestId('news-category-release'));

    expect(screen.getByTestId('news-category')).toHaveAccessibleName('Category: Releases');
    expect(cards()).toHaveLength(JOURNAL_FIXTURES.filter((p) => p.cat === 'release').length);
  });

  it('searches the article body, not just the card copy', async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.type(screen.getByTestId('news-search'), 'graded evidence');
    expect([...cards()].map((a) => a.getAttribute('href'))).toEqual(['/news/how-the-knowledge-graph-works']);
  });

  it('Clear filters resets the category and the query', async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(screen.getByTestId('news-category'));
    await user.click(screen.getByTestId('news-category-founding'));
    await user.type(screen.getByTestId('news-search'), 'zzzz-no-match');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(screen.getByTestId('news-category')).toHaveAccessibleName('Category: All');
    expect(screen.getByTestId('news-search')).toHaveValue('');
    expect(cards()).toHaveLength(JOURNAL_FIXTURES.length);
  });
});
