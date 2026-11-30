// @vitest-environment jsdom
/** /news: the category menu inside the search field narrows the cards. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { NEWS_POSTS } from '@/lib/landing/companionContent';
import NewsPage from './page';

const cards = () => document.querySelectorAll('a[href^="/news/"]');

afterEach(cleanup);

describe('NewsPage category menu', () => {
  it('sits in the search landmark and narrows the cards to one category', async () => {
    const user = userEvent.setup();
    render(<NewsPage />);
    const trigger = screen.getByTestId('news-category');
    expect(screen.getByRole('search')).toContainElement(trigger);
    expect(trigger).toHaveAccessibleName('Category: All');
    expect(cards()).toHaveLength(NEWS_POSTS.length);

    await user.click(trigger);
    await user.click(screen.getByTestId('news-category-release'));

    expect(screen.getByTestId('news-category')).toHaveAccessibleName('Category: Releases');
    expect(cards()).toHaveLength(NEWS_POSTS.filter((p) => p.cat === 'release').length);
  });

  it('Clear filters resets the category and the query', async () => {
    const user = userEvent.setup();
    render(<NewsPage />);
    await user.click(screen.getByTestId('news-category'));
    await user.click(screen.getByTestId('news-category-founding'));
    await user.type(screen.getByTestId('news-search'), 'zzzz-no-match');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(screen.getByTestId('news-category')).toHaveAccessibleName('Category: All');
    expect(screen.getByTestId('news-search')).toHaveValue('');
    expect(cards()).toHaveLength(NEWS_POSTS.length);
  });
});
